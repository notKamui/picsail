// @vitest-environment node
import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'
import type { RouterClient } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { createServerEntry, getResponseHeaders } from '@tanstack/react-start/server'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { expect, it, vi } from 'vitest'
import devSession from '@/server/auth/dev-session.dev'

it('creates an authenticated session through the oRPC login procedure', async () => {
  const database = { user: [], session: [], account: [], verification: [] }
  const auth = betterAuth({
    database: memoryAdapter(database),
    baseURL: 'http://localhost:3000',
    secret: 'a-test-secret-long-enough-for-better-auth',
    emailAndPassword: { enabled: true },
    plugins: [devSession(), tanstackStartCookies()],
  })
  const created = await auth.api.signUpEmail({
    body: { name: 'Test', email: 'test@example.test', password: 'a-test-password' },
  })

  await vi.doMock('@/server/auth', () => ({ auth }))
  try {
    const { default: login } = await import('./login.dev.rpc')
    const router = { dev: { login } }
    const handler = new RPCHandler(router)
    const server = createServerEntry({
      async fetch(request) {
        const { response } = await handler.handle(request, { prefix: '/api/rpc' })
        if (!response) throw new Error('RPC route was not matched')
        for (const cookie of getResponseHeaders().getSetCookie()) {
          response.headers.append('set-cookie', cookie)
        }
        return response
      },
    })
    let cookies: string[] = []
    const client: RouterClient<typeof router> = createORPCClient(
      new RPCLink({
        url: '/api/rpc',
        origin: 'http://localhost:3000',
        async fetch(url, init) {
          const headers = new Headers(init.headers)
          headers.set('host', 'localhost:3000')
          headers.set('origin', 'http://localhost:3000')
          const request = Object.assign(new Request(url, { ...init, headers }), {
            ip: '127.0.0.1',
          })
          const response = await server.fetch(request)
          cookies = response.headers.getSetCookie()
          return response
        },
      }),
    )

    await expect(client.dev.login({ userId: created.user.id })).resolves.toEqual({ ok: true })
    expect(cookies.length).toBeGreaterThan(0)
    const cookie = cookies.map((value) => value.split(';', 1)[0]).join('; ')
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) })
    expect(session?.user.id).toBe(created.user.id)

    await expect(client.dev.login({ userId: 'missing' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  } finally {
    vi.doUnmock('@/server/auth')
  }
})
