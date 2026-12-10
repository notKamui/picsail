import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Logger, Plugin } from 'vite'

const GUARD = 'import.meta.env.PICSAIL_DEV'

type EnvironmentReport = { removed: Set<string>; guarded: Set<string> }

export function devOnlyPlugin(): Plugin {
  let root: string
  let sourceDir: string
  let building: boolean
  let mode: string
  let logger: Logger
  const reports = new Map<string, EnvironmentReport>()

  function report(environment: string) {
    let current = reports.get(environment)
    if (!current) {
      current = { removed: new Set(), guarded: new Set() }
      reports.set(environment, current)
    }
    return current
  }

  return {
    name: 'picsail:dev-only',
    enforce: 'pre',
    config(_config, { command, mode }) {
      return {
        define: {
          [GUARD]: command === 'serve' && mode === 'development',
        },
      }
    },
    configResolved(config) {
      root = config.root
      sourceDir = resolve(root, 'src')
      building = config.command === 'build'
      mode = config.mode
      logger = config.logger
      if (building) return
      logger.info(
        `[dev-only] ${GUARD} is ${mode === 'development'} (command: serve, mode: ${mode})`,
      )
    },
    buildStart() {
      if (!building) return
      logger.info(
        `[dev-only] (${this.environment.name}) ${GUARD} is false (command: build, mode: ${mode})`,
      )
    },
    load(id) {
      if (!building) return
      const file = id.split('?', 1)[0]
      const sourcePath = relative(sourceDir, file)
      if (
        !isAbsolute(sourcePath) &&
        sourcePath !== '..' &&
        !sourcePath.startsWith(`..${sep}`) &&
        /\.dev(?:\.rpc)?\.tsx?$/.test(file)
      ) {
        const { removed } = report(this.environment.name)
        if (!removed.has(sourcePath)) {
          removed.add(sourcePath)
          logger.info(
            `[dev-only] (${this.environment.name}) Replaced module: ${join('src', sourcePath)}`,
          )
        }
        return 'export default undefined'
      }
    },
    transform(code, id) {
      if (!building || id.includes('node_modules') || !code.includes(GUARD)) return
      const file = relative(root, id.split('?', 1)[0])
      const { guarded } = report(this.environment.name)
      if (guarded.has(file)) return
      guarded.add(file)
      logger.info(`[dev-only] (${this.environment.name}) Resolved ${GUARD} to false in: ${file}`)
    },
    buildEnd() {
      if (!building) return
      const { removed, guarded } = report(this.environment.name)
      logger.info(
        `[dev-only] (${this.environment.name}) Summary: replaced ${removed.size} development-only module${removed.size === 1 ? '' : 's'}, resolved ${guarded.size} guard${guarded.size === 1 ? '' : 's'}`,
      )
      reports.delete(this.environment.name)
    },
  }
}
