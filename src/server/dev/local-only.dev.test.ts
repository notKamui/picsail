import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

const mocks = vi.hoisted(() => ({ getRequest: vi.fn(), getRequestIP: vi.fn() }))

vi.mock('@tanstack/react-start/server', () => mocks)

import assertLocalRequest from './local-only.dev'

function request(method: string, headers: Record<string, string>) {
  mocks.getRequest.mockReturnValue(new Request('http://localhost:3000/api', { method, headers }))
}

describe('assertLocalRequest', () => {
  beforeEach(() => {
    mocks.getRequestIP.mockReturnValue('::1')
  })

  it('accepts loopback requests with a matching or absent origin', () => {
    request('GET', { Host: 'localhost:3000' })
    expect(() => assertLocalRequest()).not.toThrow()
    request('POST', { Host: 'localhost:3000', Origin: 'http://localhost:3000' })
    expect(() => assertLocalRequest()).not.toThrow()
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
  ])('rejects %s', (_name, address, method, headers) => {
    mocks.getRequestIP.mockReturnValue(address)
    request(method, headers)
    expect(() => assertLocalRequest()).toThrow('only from localhost')
  })
})
