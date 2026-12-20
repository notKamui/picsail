// @vitest-environment node
import { createServer, type Plugin } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureBucketPlugin } from './ensure-bucket'

const fakeStorage: Plugin = {
  name: 'fake-storage',
  enforce: 'pre',
  load(id) {
    if (id.replaceAll('\\', '/').endsWith('/src/server/storage/index.ts')) {
      return 'export const ensureBucket = () => globalThis.testEnsureBucket()'
    }
  },
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('development bucket initialization', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
  })

  it('waits for the bucket before the development server is ready', async () => {
    let canFinish = false
    const ensureBucket = vi.fn(async () => {
      await vi.waitFor(() => expect(canFinish).toBe(true))
    })
    vi.stubGlobal('testEnsureBucket', ensureBucket)

    let ready = false
    const creatingServer = createServer({
      configFile: false,
      mode: 'development',
      logLevel: 'silent',
      server: { middlewareMode: true },
      plugins: [fakeStorage, ensureBucketPlugin()],
    }).then((server) => {
      ready = true
      return server
    })

    await vi.waitFor(() => expect(ensureBucket).toHaveBeenCalledOnce())
    expect(ready).toBe(false)

    canFinish = true
    const server = await creatingServer
    expect(ready).toBe(true)
    await server.restart()
    await server.restart(true)
    expect(ensureBucket).toHaveBeenCalledOnce()
    await server.close()
  })

  it('reports an initialization failure and prevents the server from starting', async () => {
    const failure = new Error('bucket unavailable')
    vi.stubGlobal('testEnsureBucket', vi.fn().mockRejectedValue(failure))
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      createServer({
        configFile: false,
        mode: 'development',
        logLevel: 'silent',
        server: { middlewareMode: true },
        plugins: [fakeStorage, ensureBucketPlugin()],
      }),
    ).rejects.toBe(failure)
    expect(logError).toHaveBeenCalledWith('[ensure-bucket] Startup failed:', failure)
  })
})
