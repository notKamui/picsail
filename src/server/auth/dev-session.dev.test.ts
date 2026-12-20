// @vitest-environment node
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { describe, expect, it } from 'vitest'
import devSession from './dev-session.dev'

describe('development session', () => {
  it('creates a short-lived session without exposing an HTTP sign-in endpoint', async () => {
    const database = { user: [], session: [], account: [], verification: [] }
    const auth = betterAuth({
      database: memoryAdapter(database),
      baseURL: 'http://localhost:3000',
      secret: 'a-test-secret-long-enough-for-better-auth',
      emailAndPassword: { enabled: true },
      plugins: [devSession()],
    })
    const created = await auth.api.signUpEmail({
      body: { name: 'Test', email: 'test@example.test', password: 'a-test-password' },
    })
    const before = Date.now()
    const response = await auth.api.devSignIn({
      body: { userId: created.user.id },
      asResponse: true,
    })
    expect(response.status).toBe(200)
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(';', 1)[0])
      .join('; ')
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) })
    expect(session?.user.id).toBe(created.user.id)
    expect(session?.session.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 60 * 60 * 1000)
    expect(session?.session.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000)
    expect(database.user).toHaveLength(1)

    const missing = await auth.api.devSignIn({
      body: { userId: 'missing' },
      asResponse: true,
    })
    expect(missing.status).toBe(404)
    const external = await auth.handler(
      new Request('http://localhost:3000/api/auth/dev-sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
        body: JSON.stringify({ userId: created.user.id }),
      }),
    )
    expect(external.status).toBe(404)
  })
})
