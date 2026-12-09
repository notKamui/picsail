import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

const mocks = vi.hoisted(() => ({
  findAdmin: vi.fn(),
  listUsers: vi.fn(),
  updateAdmin: vi.fn(),
  signUp: vi.fn(),
  authHandler: vi.fn(),
}))

vi.mock('@/lib/env/server', () => ({ env: { BASE_URL: 'http://localhost:3000' } }))
vi.mock('@/server/auth', () => ({
  auth: { api: { signUpEmail: mocks.signUp }, handler: mocks.authHandler },
}))
vi.mock('@/server/db', () => ({
  db: {
    select: () => ({
      from: () => ({ where: mocks.findAdmin, orderBy: mocks.listUsers }),
    }),
    update: () => ({ set: () => ({ where: mocks.updateAdmin }) }),
  },
}))

function request(path: string, method = 'GET', body?: string, origin = 'http://localhost:3000') {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: { Host: 'localhost:3000', Origin: origin },
    body,
  })
}

describe('dev login', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.resetAllMocks()
    mocks.findAdmin.mockResolvedValue([])
    mocks.listUsers.mockResolvedValue([{ id: 'user-1', name: 'User', email: 'user@example.test' }])
    mocks.updateAdmin.mockResolvedValue(undefined)
    mocks.signUp.mockResolvedValue(undefined)
  })

  it('rejects non-local peers and cross-origin requests before touching the database', async () => {
    const { default: handle } = await import('./dev-login.dev')
    const remote = await handle(request('/api/__dev/login/users'), '192.0.2.1')
    const unknown = await handle(request('/api/__dev/login/users'), undefined)
    const crossOrigin = await handle(
      request('/api/__dev/login', 'POST', '{"userId":"user-1"}', 'http://evil.test'),
      '127.0.0.1',
    )
    const badHost = await handle(
      new Request('http://evil.test/api/__dev/login/users', { headers: { Host: 'evil.test' } }),
      '127.0.0.1',
    )
    expect([remote.status, unknown.status, crossOrigin.status, badHost.status]).toEqual([
      403, 403, 403, 403,
    ])
    expect(mocks.findAdmin).not.toHaveBeenCalled()
  })

  it('creates the helper on first use and reuses it for concurrent requests', async () => {
    const { default: handle } = await import('./dev-login.dev')
    const responses = await Promise.all([
      handle(request('/api/__dev/login/users'), '::1'),
      handle(request('/api/__dev/login/users'), '127.0.0.1'),
    ])
    expect(await responses[0].json()).toEqual([
      { id: 'user-1', name: 'User', email: 'user@example.test' },
    ])
    expect(responses[1].status).toBe(200)
    expect(mocks.signUp).toHaveBeenCalledOnce()
    expect(mocks.updateAdmin).toHaveBeenCalledOnce()
  })

  it('retries helper initialization after a failure', async () => {
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { default: handle } = await import('./dev-login.dev')
      mocks.signUp.mockRejectedValueOnce(new Error('database unavailable'))
      const failed = await handle(request('/api/__dev/login/users'), '::1')
      const retried = await handle(request('/api/__dev/login/users'), '::1')
      expect(failed.status).toBe(500)
      expect(retried.status).toBe(200)
      expect(mocks.signUp).toHaveBeenCalledTimes(2)
      expect(logError).toHaveBeenCalled()
    } finally {
      logError.mockRestore()
    }
  })

  it('validates input and forwards impersonation cookies', async () => {
    const { default: handle } = await import('./dev-login.dev')
    const invalid = await handle(request('/api/__dev/login', 'POST', '{'), '::1')
    const oversized = await handle(request('/api/__dev/login', 'POST', 'x'.repeat(4097)), '::1')
    expect(invalid.status).toBe(400)
    expect(oversized.status).toBe(413)
    expect(mocks.findAdmin).not.toHaveBeenCalled()
    mocks.authHandler
      .mockResolvedValueOnce(
        new Response('{}', { headers: { 'Set-Cookie': 'admin=abc; HttpOnly' } }),
      )
      .mockResolvedValueOnce(
        new Response('{"ok":true}', {
          headers: [
            ['Set-Cookie', 'session=xyz; HttpOnly'],
            ['Set-Cookie', 'other=123; Path=/'],
          ],
        }),
      )
    const response = await handle(
      request('/api/__dev/login', 'POST', '{"userId":"user-1"}'),
      '::ffff:127.0.0.1',
    )
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie()).toEqual(['session=xyz; HttpOnly', 'other=123; Path=/'])
    const impersonationRequest: Request = mocks.authHandler.mock.calls[1][0]
    expect(impersonationRequest.headers.get('cookie')).toBe('admin=abc')
    expect(await impersonationRequest.json()).toEqual({ userId: 'user-1' })
  })
})
