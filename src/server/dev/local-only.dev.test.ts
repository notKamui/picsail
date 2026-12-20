// @vitest-environment node
import { call } from '@orpc/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getRequest: vi.fn(),
  getRequestIP: vi.fn(),
  listUsers: vi.fn(),
  devSignIn: vi.fn(),
}))

await vi.mock('@tanstack/react-start/server', () => ({
  getRequest: mocks.getRequest,
  getRequestIP: mocks.getRequestIP,
}))
await vi.mock('@/server/auth', () => ({ auth: { api: { devSignIn: mocks.devSignIn } } }))
await vi.mock('@/server/db', () => ({
  db: { select: () => ({ from: () => ({ orderBy: mocks.listUsers }) }) },
}))

import login from './login.dev.rpc'
import users from './users.dev.rpc'

function request(method: string, headers: Record<string, string>) {
  mocks.getRequest.mockReturnValue(new Request('http://localhost:3000/api', { method, headers }))
}

describe('local-only development procedures', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getRequestIP.mockReturnValue('::1')
    mocks.listUsers.mockResolvedValue([])
    mocks.devSignIn.mockResolvedValue({ ok: true })
  })

  it('allows both procedures for local requests', async () => {
    request('GET', { Host: 'localhost:3000' })
    await expect(call(users, undefined)).resolves.toEqual([])
    request('POST', { Host: 'localhost:3000', Origin: 'http://localhost:3000' })
    await expect(call(login, { userId: 'user-1' })).resolves.toEqual({ ok: true })
    expect(mocks.listUsers).toHaveBeenCalledOnce()
    expect(mocks.devSignIn).toHaveBeenCalledWith({ body: { userId: 'user-1' } })
  })

  it.each([
    ['remote peer', '192.0.2.1', 'GET', { Host: 'localhost:3000' }],
    ['unknown peer', undefined, 'GET', { Host: 'localhost:3000' }],
    ['foreign host', '127.0.0.1', 'GET', { Host: 'evil.test' }],
    [
      'cross-origin read',
      '127.0.0.1',
      'GET',
      { Host: 'localhost:3000', Origin: 'http://evil.test' },
    ],
    ['originless write', '127.0.0.1', 'POST', { Host: 'localhost:3000' }],
    [
      'cross-origin write',
      '127.0.0.1',
      'POST',
      { Host: 'localhost:3000', Origin: 'http://evil.test' },
    ],
  ])('rejects %s before either handler runs', async (_name, address, method, headers) => {
    mocks.getRequestIP.mockReturnValue(address)
    request(method, headers)
    await expect(call(users, undefined)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(call(login, { userId: 'user-1' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(mocks.listUsers).not.toHaveBeenCalled()
    expect(mocks.devSignIn).not.toHaveBeenCalled()
  })
})
