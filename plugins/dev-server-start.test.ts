// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer, resolveConfig } from 'vite'
import { afterEach, beforeEach, expect, expectTypeOf, it, vi } from 'vitest'
import type { DevModules } from '../src/dev-modules.gen'
import { createDevStartupPlugin } from './dev-server-start'

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('loads source modules with types tied to their paths', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'picsail-vite-loader-'))
  const loaded = vi.fn()
  const server = await createServer({
    configFile: false,
    cacheDir,
    mode: 'development',
    logLevel: 'silent',
    server: { middlewareMode: true },
    plugins: [
      {
        name: 'fake-env',
        enforce: 'pre',
        load(id) {
          if (id.replaceAll('\\', '/').endsWith('/src/lib/env/server.ts')) {
            return "export const env = { BASE_URL: 'http://localhost:3000' }"
          }
        },
      },
      createDevStartupPlugin('loader-test', async ({ loadModule }) => {
        const module = await loadModule('/src/lib/env/server.ts')
        expectTypeOf(module).toEqualTypeOf<DevModules['/src/lib/env/server.ts']>()
        expectTypeOf<'/src/lib/env/missing.ts'>().not.toExtend<Parameters<typeof loadModule>[0]>()
        expect(module.env.BASE_URL).toBe('http://localhost:3000')
        loaded()
      })(),
    ],
  })
  try {
    expect(loaded).toHaveBeenCalledOnce()
  } finally {
    await server.close()
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('does not initialize during tests or builds', async () => {
  const initialize = vi.fn(async () => {})
  const plugin = createDevStartupPlugin('test', initialize)()
  const server = await createServer({
    configFile: false,
    mode: 'test',
    logLevel: 'silent',
    server: { middlewareMode: true },
    plugins: [plugin],
  })
  await server.close()

  const buildConfig = await resolveConfig(
    { configFile: false, logLevel: 'silent', plugins: [plugin] },
    'build',
  )
  expect(buildConfig.plugins.some(({ name }) => name === 'picsail-test')).toBe(false)
  expect(initialize).not.toHaveBeenCalled()
})

it('logs when the final dev server is cleaned up', async () => {
  const cleanupLog = vi.mocked(console.info)
  const server = await createServer({
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true },
    plugins: [createDevStartupPlugin('cleanup-test', async () => {})()],
  })

  await server.close()
  expect(cleanupLog).toHaveBeenCalledWith('[cleanup-test] Cleanup complete.')
})

it('runs startup steps again only after a fully stopped server is started', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'picsail-vite-start-'))
  const configFile = join(directory, 'vite.config.ts')
  const pluginUrl = pathToFileURL(resolve('plugins/dev-server-start.ts')).href
  const database = vi.fn()
  const storage = vi.fn()
  const configLoaded = vi.fn()
  const afterStartup = vi.fn()
  vi.stubGlobal('testDatabaseStartup', database)
  vi.stubGlobal('testStorageStartup', storage)
  vi.stubGlobal('testConfigLoaded', configLoaded)
  vi.stubGlobal('testAfterStartup', afterStartup)

  try {
    await writeFile(
      configFile,
      `import { createDevStartupPlugin } from ${JSON.stringify(pluginUrl)}
globalThis.testConfigLoaded()
export default {
  plugins: [
    createDevStartupPlugin('database', async () => globalThis.testDatabaseStartup())(),
    createDevStartupPlugin('storage', async () => globalThis.testStorageStartup())(),
    { name: 'test-after-startup', configureServer() { globalThis.testAfterStartup() } },
  ],
}
`,
    )
    const options = {
      configFile,
      root: process.cwd(),
      mode: 'development',
      logLevel: 'silent' as const,
      server: { middlewareMode: true },
    }

    const server = await createServer(options)
    try {
      expect(database).toHaveBeenCalledOnce()
      expect(storage).toHaveBeenCalledOnce()

      await server.restart()
      await server.restart(true)
      expect(configLoaded).toHaveBeenCalledTimes(3)
      expect(database).toHaveBeenCalledOnce()
      expect(storage).toHaveBeenCalledOnce()

      afterStartup.mockImplementationOnce(() => {
        throw new Error('restart failed')
      })
      await server.restart()
      await server.restart()
      expect(configLoaded).toHaveBeenCalledTimes(5)
      expect(database).toHaveBeenCalledOnce()
      expect(storage).toHaveBeenCalledOnce()
    } finally {
      await server.close()
    }

    const newServer = await createServer(options)
    try {
      expect(database).toHaveBeenCalledTimes(2)
      expect(storage).toHaveBeenCalledTimes(2)
    } finally {
      await newServer.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
