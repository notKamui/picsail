import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'

interface ProcedureFile {
  filePath: string
  route: string[]
  dev: boolean
}

interface RouterNode {
  procedures: Map<string, string>
  children: Map<string, RouterNode>
}

export interface ORPCRouterPluginOptions {
  proceduresDir: string
  outputFile: string
}

/**
 * Creates an empty node while constructing the generated oRPC router tree.
 * @returns A node with independent procedure and child maps.
 */
function createNode(): RouterNode {
  return { procedures: new Map(), children: new Map() }
}

/**
 * Converts a procedure filename segment into a safe router property name.
 * @param segment - File or directory segment, optionally using hyphens.
 * @returns A camel-cased property name.
 * @throws If the segment cannot be represented as a supported identifier.
 */
function toRouteSegment(segment: string): string {
  if (!/^[A-Za-z_$][\w$]*(?:-[A-Za-z0-9_$]+)*$/.test(segment)) {
    throw new Error(`Invalid oRPC route segment: ${segment}`)
  }

  return segment.replaceAll(/-([A-Za-z0-9_$])/g, (_, character: string) => character.toUpperCase())
}

/**
 * Recursively discovers .rpc.ts files for the router generation plugin.
 * @param directory - Directory currently being scanned.
 * @param root - Procedure root used to derive route segments.
 * @returns Absolute file paths and their validated router paths.
 * @throws For filesystem errors or invalid/prohibited route segments.
 */
async function findProcedures(directory: string, root: string): Promise<ProcedureFile[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: ProcedureFile[] = []

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name)

    if (entry.isDirectory()) {
      files.push(...(await findProcedures(absolutePath, root)))
      continue
    }

    if (!entry.isFile() || !entry.name.endsWith('.rpc.ts')) continue

    const relativePath = path.relative(root, absolutePath).replaceAll(path.sep, '/')
    const dev = entry.name.endsWith('.dev.rpc.ts')
    const route = relativePath
      .slice(0, -(dev ? '.dev.rpc.ts' : '.rpc.ts').length)
      .split(/[/.]/)
      .map(toRouteSegment)

    if (route.some((segment) => segment === '__proto__')) {
      throw new Error(`Invalid oRPC procedure filename: ${relativePath}`)
    }

    files.push({ filePath: absolutePath, route, dev })
  }

  return files
}

/**
 * Builds the generated router module text from discovered procedure files.
 * @param files - Procedure files and route segments, in output order.
 * @param outputPath - Generated module path used to calculate relative imports.
 * @returns TypeScript source containing imports and the nested router object.
 * @throws When a procedure route conflicts with another procedure or branch.
 */
function buildRouter(files: ProcedureFile[], outputPath: string): string {
  const root = createNode()
  const devRoot = createNode()

  for (const file of files) {
    let node = file.dev ? devRoot : root

    for (const segment of file.route.slice(0, -1)) {
      let child = node.children.get(segment)
      if (!child) {
        child = createNode()
        node.children.set(segment, child)
      }

      if (node.procedures.has(segment)) {
        throw new Error(`oRPC route conflicts with a procedure: ${file.route.join('.')}`)
      }

      node = child
    }

    const procedure = file.route.at(-1)!
    if (node.procedures.has(procedure) || node.children.has(procedure)) {
      throw new Error(`Duplicate oRPC route: ${file.route.join('.')}`)
    }

    node.procedures.set(procedure, file.filePath)
  }

  for (const key of [...devRoot.procedures.keys(), ...devRoot.children.keys()]) {
    if (root.procedures.has(key) || root.children.has(key)) {
      throw new Error(`Development oRPC route conflicts with a production route: ${key}`)
    }
  }

  const imports = files
    .map((file, index) => {
      const relativePath = path
        .relative(path.dirname(outputPath), file.filePath)
        .replaceAll(path.sep, '/')
      const modulePath = relativePath.startsWith('.') ? relativePath : `./${relativePath}`
      return `import procedure${index} from '${modulePath}'`
    })
    .join('\n')

  const procedureNames = new Map(files.map((file, index) => [file.filePath, `procedure${index}`]))

  /**
   * Renders a subtree as an indented object literal in the generated module.
   * @param node - Router tree node to serialize.
   * @param indent - Current indentation width in spaces.
   * @returns Source text for the node and its descendants.
   */
  function serialize(node: RouterNode, indent = 0): string {
    const entries = [
      ...[...node.procedures].map(([key, filePath]) => `${key}: ${procedureNames.get(filePath)}`),
      ...[...node.children].map(([key, child]) => `${key}: ${serialize(child, indent + 2)}`),
    ]

    if (entries.length === 0) return '{}'

    const entryIndent = ' '.repeat(indent + 2)
    const closingIndent = ' '.repeat(indent)
    return `{\n${entries.map((entry) => `${entryIndent}${entry},`).join('\n')}\n${closingIndent}}`
  }

  const hasDevRoutes = devRoot.procedures.size + devRoot.children.size > 0
  if (!hasDevRoutes) {
    return `// This file is generated by the oRPC Vite plugin. Do not edit.
${imports}

export const router = ${serialize(root)}
`
  }

  // The guard is false in every build, so development routes are absent from production.
  return `// This file is generated by the oRPC Vite plugin. Do not edit.
${imports}

const productionRouter = ${serialize(root)}

const developmentRouter = ${serialize(devRoot)}

export const router = {
  ...productionRouter,
  ...(import.meta.env.PICSAIL_DEV ? developmentRouter : ({} as typeof developmentRouter)),
}
`
}

/**
 * Discovers procedures and writes the generated router only if its text changed.
 * Creates the output directory as needed and propagates filesystem errors.
 * @param proceduresDir - Root directory containing procedure modules.
 * @param outputPath - Destination generated TypeScript file.
 * @returns True if the file was written, false if it was already up to date.
 */
async function generate(proceduresDir: string, outputPath: string) {
  const foundFiles = await findProcedures(proceduresDir, proceduresDir)
  const files = foundFiles.reduce<ProcedureFile[]>((sorted, file) => {
    const index = sorted.findIndex((entry) => entry.filePath.localeCompare(file.filePath) > 0)
    if (index === -1) sorted.push(file)
    else sorted.splice(index, 0, file)
    return sorted
  }, [])
  const content = buildRouter(files, outputPath)

  await mkdir(path.dirname(outputPath), { recursive: true })

  try {
    if ((await readFile(outputPath, 'utf8')) === content) return false
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  await writeFile(outputPath, content)
  return true
}

/**
 * Creates the Vite plugin that generates the oRPC router at configuration time and
 * watches for procedure additions/removals in development.
 * @param options - Procedure directory and generated output path, relative to Vite root.
 * @returns A plugin whose hooks write the router and register filesystem watchers.
 */
export function orpcRouterPlugin(options: ORPCRouterPluginOptions): Plugin {
  let proceduresDir: string
  let outputPath: string
  let server: ViteDevServer | undefined
  let updateTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * Debounces regeneration after a watched procedure is added or removed.
   * Generator failures are logged through Vite's logger.
   * @returns A promise resolving after the update has been scheduled.
   */
  async function update() {
    if (!server) return
    clearTimeout(updateTimer)
    updateTimer = setTimeout(() => {
      void generate(proceduresDir, outputPath).catch((error: unknown) => {
        server?.config.logger.error(
          `[orpc-router] ${error instanceof Error ? error.message : String(error)}`,
        )
      })
    }, 30)
  }

  return {
    name: 'picsail:orpc-router',
    enforce: 'pre',
    async configResolved(config) {
      proceduresDir = path.resolve(config.root, options.proceduresDir)
      outputPath = path.resolve(config.root, options.outputFile)
      await generate(proceduresDir, outputPath)
    },
    configureServer(devServer) {
      server = devServer
      devServer.watcher.add(proceduresDir)
      devServer.watcher.on('add', update)
      devServer.watcher.on('unlink', update)
    },
  }
}
