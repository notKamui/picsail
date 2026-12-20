// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdtemp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequestHandler } from './serve'

describe('production request handler', () => {
  let directory: string
  let server: ReturnType<typeof Bun.serve>
  const contents = 'asset contents '.repeat(100)

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'picsail-serve-'))
    await mkdir(join(directory, 'assets'))
    await writeFile(join(directory, 'assets', 'app.js'), contents)
    await writeFile(join(directory, 'empty.txt'), '')
    await writeFile(join(directory, 'limit.bin'), Buffer.alloc(5 * 1024 * 1024, 42))
    await writeFile(join(directory, 'large.bin'), Buffer.alloc(5 * 1024 * 1024 + 1, 42))
    await writeFile(join(directory, 'large.txt'), 'a'.repeat(5 * 1024 * 1024 + 1))
    await writeFile(join(directory, 'about.html'), 'about')
    await writeFile(join(directory, '.secret'), 'private')
    await writeFile(join(directory, 'name with space.txt'), 'spaced')

    server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: await createRequestHandler(directory, (request) => {
        return Response.json({
          path: new URL(request.url).pathname,
          method: request.method,
          ip: 'ip' in request ? request.ip : null,
        })
      }),
    })
  })

  afterAll(async () => {
    await server?.stop(true)
    if (directory) await rm(directory, { recursive: true, force: true })
  })

  it('serves preloaded assets with caching, gzip, HEAD, and conditional GET', async () => {
    const url = new URL('/assets/app.js', server.url)
    const response = await fetch(url, { headers: { 'accept-encoding': 'gzip' } })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(response.headers.get('content-encoding')).toBe('gzip')
    expect(await response.text()).toBe(contents)

    const etag = response.headers.get('etag')
    expect(etag).toBeTruthy()
    const head = await fetch(url, { method: 'HEAD', headers: { 'accept-encoding': 'gzip' } })
    expect(head.headers.get('content-encoding')).toBe('gzip')
    expect(await head.text()).toBe('')
    const cached = await fetch(url, { headers: { 'if-none-match': etag! } })
    expect(cached.status).toBe(304)
    const identity = await fetch(url, { headers: { 'accept-encoding': 'gzip;q=0, *;q=1' } })
    expect(identity.headers.get('content-encoding')).toBeNull()
    expect(await identity.text()).toBe(contents)
  })

  it('serves non-preloaded files and byte ranges through the static fallback', async () => {
    const limit = await fetch(new URL('/limit.bin', server.url), { method: 'HEAD' })
    expect(limit.headers.get('cache-control')).toBe('public, max-age=3600')

    const empty = await fetch(new URL('/empty.txt', server.url))
    expect(empty.status).toBe(200)
    expect(await empty.text()).toBe('')

    const response = await fetch(new URL('/large.bin', server.url), {
      headers: { range: 'bytes=1-3' },
    })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 1-3/5242881')
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([42, 42, 42])
    const suffix = await fetch(new URL('/large.bin', server.url), {
      headers: { range: 'bytes=-2' },
    })
    expect(suffix.headers.get('content-range')).toBe('bytes 5242879-5242880/5242881')
    expect([...new Uint8Array(await suffix.arrayBuffer())]).toEqual([42, 42])
    const invalid = await fetch(new URL('/large.bin', server.url), {
      headers: { range: 'bytes=9999999-' },
    })
    expect(invalid.status).toBe(416)
    expect(invalid.headers.get('content-range')).toBe('bytes */5242881')

    const head = await fetch(new URL('/large.bin', server.url), { method: 'HEAD' })
    expect(head.headers.get('content-length')).toBe('5242881')
    expect(await head.text()).toBe('')
    const cached = await fetch(new URL('/large.bin', server.url), {
      headers: { 'if-none-match': head.headers.get('etag')! },
    })
    expect(cached.status).toBe(304)
    const modified = await fetch(new URL('/large.bin', server.url), {
      headers: { 'if-modified-since': head.headers.get('last-modified')! },
    })
    expect(modified.status).toBe(304)
    const precondition = await fetch(new URL('/large.bin', server.url), {
      headers: { 'if-match': '"different"' },
    })
    expect(precondition.status).toBe(412)
  })

  it('streams compressed on-demand files without preloading them', async () => {
    for (const encoding of ['gzip', 'br']) {
      const response = await fetch(new URL('/large.txt', server.url), {
        headers: { 'accept-encoding': encoding },
      })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-encoding')).toBe(encoding)
      const body = await response.text()
      expect(body.length).toBe(5 * 1024 * 1024 + 1)
    }
  })

  it('resolves safe encoded and extensionless paths without exposing hidden files', async () => {
    const encoded = await fetch(new URL('/name%20with%20space.txt', server.url))
    expect(await encoded.text()).toBe('spaced')
    const alias = await fetch(new URL('/about', server.url))
    expect(await alias.text()).toBe('about')
    const hidden = await fetch(new URL('/.secret', server.url))
    expect(await hidden.json()).toMatchObject({ path: '/.secret' })
    const malformed = await fetch(new URL('/%invalid', server.url))
    expect(malformed.status).toBe(400)
  })

  it('passes unmatched paths and non-GET requests to the app with their original request', async () => {
    for (const [path, method] of [
      ['/missing', 'GET'],
      ['/assets/app.js', 'POST'],
    ]) {
      const response = await fetch(new URL(path, server.url), { method })
      expect(await response.json()).toEqual({ path, method, ip: '127.0.0.1' })
    }
  })

  it('does not follow a replacement for an indexed on-demand file', async () => {
    await rename(join(directory, 'large.bin'), join(directory, 'original.bin'))
    await writeFile(join(directory, 'large.bin'), 'replacement')
    const response = await fetch(new URL('/large.bin', server.url))
    expect(await response.json()).toMatchObject({ path: '/large.bin' })
  })
})
