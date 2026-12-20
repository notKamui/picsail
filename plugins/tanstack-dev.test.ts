// @vitest-environment node
import { once } from 'node:events'
import { createServer as createHttpServer } from 'node:http'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { createServer, isRunnableDevEnvironment } from 'vite'
import { expect, it, vi } from 'vitest'

it('routes development requests to the TanStack Start server', async () => {
  const vite = await createServer({
    configFile: false,
    mode: 'development',
    logLevel: 'silent',
    server: { port: 0 },
    plugins: [tanstackStart()],
  })
  const http = createHttpServer(vite.middlewares)

  try {
    const environment = vite.environments.ssr
    if (!isRunnableDevEnvironment(environment)) throw new Error('SSR environment is not runnable')
    vi.spyOn(environment.runner, 'import').mockResolvedValue({
      default: { fetch: () => new Response('TanStack SSR') },
    })

    http.listen(0, '127.0.0.1')
    await once(http, 'listening')
    const address = http.address()
    if (!address || typeof address === 'string') throw new Error('HTTP server did not start')
    const response = await fetch(`http://127.0.0.1:${address.port}/`)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('TanStack SSR')
  } finally {
    if (http.listening) {
      const closed = once(http, 'close')
      http.close()
      await closed
    }
    await vite.close()
    vi.restoreAllMocks()
  }
})
