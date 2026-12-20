// @vitest-environment node
import { resolve } from 'node:path'
import { createServer, type Plugin } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { migrateDatabasePlugin } from './migrate-database'

const migrateDatabase = vi.hoisted(() => vi.fn())
await vi.mock('../src/server/db/migrate', () => ({ migrateDatabase }))

const fakeEnv: Plugin = {
  name: 'fake-env',
  enforce: 'pre',
  load(id) {
    if (id.replaceAll('\\', '/').endsWith('/src/lib/env/server.ts')) {
      return "export const env = { DATABASE_URL: 'postgres://localhost/test' }"
    }
  },
}

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  vi.resetAllMocks()
  vi.restoreAllMocks()
})

describe('development database migrations', () => {
  it('waits for migrations before the development server is ready', async () => {
    let canFinish = false
    migrateDatabase.mockImplementationOnce(async () => {
      await vi.waitFor(() => expect(canFinish).toBe(true))
    })

    let ready = false
    const creatingServer = createServer({
      configFile: false,
      mode: 'development',
      logLevel: 'silent',
      server: { middlewareMode: true },
      plugins: [fakeEnv, migrateDatabasePlugin()],
    }).then((server) => {
      ready = true
      return server
    })

    await vi.waitFor(() => expect(migrateDatabase).toHaveBeenCalledOnce())
    expect(migrateDatabase).toHaveBeenCalledWith(
      expect.anything(),
      resolve(process.cwd(), '.drizzle'),
    )
    expect(ready).toBe(false)

    canFinish = true
    const server = await creatingServer
    expect(ready).toBe(true)
    await server.restart()
    await server.restart(true)
    expect(migrateDatabase).toHaveBeenCalledOnce()
    await server.close()
  })

  it('reports a migration failure and prevents the server from starting', async () => {
    const failure = new Error('migration failed')
    migrateDatabase.mockRejectedValueOnce(failure)
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      createServer({
        configFile: false,
        mode: 'development',
        logLevel: 'silent',
        server: { middlewareMode: true },
        plugins: [fakeEnv, migrateDatabasePlugin()],
      }),
    ).rejects.toBe(failure)
    expect(logError).toHaveBeenCalledWith('[migrate-database] Startup failed:', failure)
    logError.mockRestore()
  })
})
