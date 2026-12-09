import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, createServer } from 'vite'
import { expect, expectTypeOf, it } from 'vite-plus/test'
import * as z from 'zod'
import { devOnlyPlugin } from './dev-only'
import { createDevModuleLoader } from './dev-server-start'
import { orpcRouterPlugin } from './orpc-router'

type FeatureModules = {
  '/src/feature.dev.ts': unknown
}

type RouterModules = {
  '/src/server/orpc/router.gen.ts': unknown
}

function routerPlugins() {
  return [
    orpcRouterPlugin({
      proceduresDir: 'src/server',
      outputFile: 'src/server/orpc/router.gen.ts',
    }),
    devOnlyPlugin(),
  ]
}

it('keeps marked modules in development and strips them from client and server builds', async () => {
  const root = await mkdtemp(join(tmpdir(), 'picsail-dev-only-'))
  try {
    await mkdir(join(root, 'src'))
    await writeFile(join(root, 'src', 'feature.dev.ts'), "export default 'development-only-secret'")
    await writeFile(join(root, 'dependency.dev.ts'), "export default 'dependency-still-present'")
    await writeFile(
      join(root, 'entry.ts'),
      "import feature from './src/feature.dev.ts'; import dependency from './dependency.dev.ts'; console.log(feature, dependency, import.meta.env.PICSAIL_DEV ? 'dev-branch' : 'safe-branch');",
    )

    const server = await createServer({
      configFile: false,
      root,
      logLevel: 'silent',
      server: { middlewareMode: true },
      plugins: [devOnlyPlugin()],
    })

    try {
      const loadModule = createDevModuleLoader<FeatureModules>(server)
      const feature = z
        .object({ default: z.string() })
        .parse(await loadModule('/src/feature.dev.ts'))
      expectTypeOf(feature.default).toEqualTypeOf<string>()
      expectTypeOf<'/src/missing.ts'>().not.toExtend<Parameters<typeof loadModule>[0]>()
      expect(feature.default).toBe('development-only-secret')
      expect(server.config.define?.['import.meta.env.PICSAIL_DEV']).toBe(true)
    } finally {
      await server.close()
    }

    for (const ssr of [false, true]) {
      const result = await build({
        configFile: false,
        root,
        logLevel: 'silent',
        plugins: [devOnlyPlugin()],
        define: { 'import.meta.env.DEV': true },
        build: {
          write: false,
          ssr,
          rolldownOptions: { input: join(root, 'entry.ts') },
        },
      })
      const outputs = Array.isArray(result) ? result : [result]
      const code = outputs.flatMap((result) => {
        if (!('output' in result)) throw new Error('Unexpected build watcher')
        return result.output.flatMap((item) => (item.type === 'chunk' ? [item.code] : []))
      })
      expect(code.join('\n')).not.toContain('development-only-secret')
      expect(code.join('\n')).not.toContain('dev-branch')
      expect(code.join('\n')).toContain('dependency-still-present')
      expect(code.join('\n')).toContain('safe-branch')
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('excludes generated development routes and their implementation from builds', async () => {
  const root = await mkdtemp(join(tmpdir(), 'picsail-dev-router-'))
  try {
    await mkdir(join(root, 'src', 'server', 'dev'), { recursive: true })
    await mkdir(join(root, 'src', 'server', 'files'))
    await writeFile(
      join(root, 'src', 'server', 'dev', 'login.dev.rpc.ts'),
      "if (globalThis.devProcedureMarker) console.log('development-route-implementation'); export default 'dev-login'",
    )
    await writeFile(
      join(root, 'src', 'server', 'files', 'list.rpc.ts'),
      "export default 'public-files-list'",
    )
    const routerPath = join(root, 'src', 'server', 'orpc', 'router.gen.ts')
    const server = await createServer({
      configFile: false,
      root,
      logLevel: 'silent',
      server: { middlewareMode: true },
      plugins: routerPlugins(),
    })
    try {
      const loadModule = createDevModuleLoader<RouterModules>(server)
      const { router } = z
        .object({
          router: z.strictObject({
            dev: z.strictObject({ login: z.string() }),
            files: z.strictObject({ list: z.string() }),
          }),
        })
        .parse(await loadModule('/src/server/orpc/router.gen.ts'))
      expect(router).toEqual({ dev: { login: 'dev-login' }, files: { list: 'public-files-list' } })
    } finally {
      await server.close()
    }

    for (const ssr of [false, true]) {
      for (const mode of ['production', 'development']) {
        const result = await build({
          configFile: false,
          root,
          mode,
          logLevel: 'silent',
          plugins: routerPlugins(),
          build: {
            write: false,
            ssr,
            lib: { entry: routerPath, formats: ['es'] },
          },
        })
        const outputs = Array.isArray(result) ? result : [result]
        const code = outputs.flatMap((output) => {
          if (!('output' in output)) throw new Error('Unexpected build watcher')
          return output.output.flatMap((item) => (item.type === 'chunk' ? [item.code] : []))
        })
        expect(code).toHaveLength(1)
        expect(code[0]).not.toContain('development-route-implementation')
        expect(code[0]).not.toContain('dev-login')

        const url = `data:text/javascript;base64,${Buffer.from(code[0]).toString('base64')}`
        const { router } = await import(/* @vite-ignore */ url)
        expect(router).toEqual({ files: { list: 'public-files-list' } })
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
