import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { open, readdir, type FileHandle } from 'node:fs/promises'
import { extname, relative, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { inArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { migrateDatabase } from '../src/server/db/migrate'
import { user } from '../src/server/db/schema/auth'

const clientDirectory = fileURLToPath(new URL('../dist/client/', import.meta.url))
const serverEntry = new URL('../dist/server/server.js', import.meta.url)
const migrationsDirectory = fileURLToPath(new URL('../.drizzle/', import.meta.url))
const localEnvFile = fileURLToPath(new URL('../.env', import.meta.url))
const maxPreloadBytes = 5 * 1024 * 1024
const gzipMinimumBytes = 1024

const mimeTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.htm': 'text/html; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

type PreloadedAsset = {
  bytes: Uint8Array
  compressed?: Uint8Array
  etag: string
  contentType: string
  immutable: boolean
}

type StaticAsset = {
  path: string
  contentType: string
  device: number
  inode: number
  preloaded?: PreloadedAsset
}

function isCompressible(contentType: string) {
  const type = contentType.split(';', 1)[0].trim()
  return (
    type.startsWith('text/') ||
    type === 'application/javascript' ||
    type === 'application/json' ||
    type === 'application/xml' ||
    type === 'application/wasm' ||
    type === 'image/svg+xml' ||
    type.endsWith('+json') ||
    type.endsWith('+xml')
  )
}

function acceptsGzip(header: string | null) {
  return encodingQuality(header, 'gzip') > 0
}

function encodingQuality(header: string | null, encoding: string) {
  const encodings = new Map<string, number>()
  for (const part of header?.toLowerCase().split(',') ?? []) {
    const [name, ...parameters] = part.trim().split(';')
    const quality = parameters.find((parameter) => parameter.trim().startsWith('q='))
    encodings.set(name.trim(), Number(quality?.trim().slice(2) ?? 1))
  }
  return encodings.get(encoding) ?? encodings.get('*') ?? 0
}

function matchesEtag(header: string | null, etag: string) {
  return (
    header?.split(',').some((candidate) => {
      const value = candidate.trim()
      return (
        value === '*' || value === etag || value.replace(/^W\//, '') === etag.replace(/^W\//, '')
      )
    }) ?? false
  )
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const paths: string[] = []

  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.well-known') continue
    const path = `${directory}${sep}${entry.name}`
    if (entry.isDirectory()) paths.push(...(await listFiles(path)))
    else if (entry.isFile()) paths.push(path)
  }

  return paths
}

async function preloadStaticAssets(directory: string) {
  const assets = new Map<string, StaticAsset>()

  for (const path of await listFiles(directory)) {
    const relativePath = relative(directory, path).split(sep).join('/')
    const file = Bun.file(path)
    const metadata = await file.stat()
    const contentType = mimeTypes[extname(path).toLowerCase()] ?? file.type
    const asset: StaticAsset = { path, contentType, device: metadata.dev, inode: metadata.ino }
    assets.set(`/${relativePath}`, asset)
    if (metadata.size === 0 || metadata.size > maxPreloadBytes) continue

    const bytes = await file.bytes()
    const compressed =
      bytes.byteLength >= gzipMinimumBytes && isCompressible(contentType)
        ? Bun.gzipSync(bytes)
        : undefined
    const digest = createHash('sha1').update(bytes).digest('hex')

    asset.preloaded = {
      bytes,
      compressed,
      etag: `W/"${digest}-${bytes.byteLength}"`,
      contentType,
      immutable: relativePath.startsWith('assets/'),
    }
  }

  return assets
}

function servePreloaded(request: Request, asset: PreloadedAsset) {
  const headers = new Headers({
    'Cache-Control': asset.immutable
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=3600',
    'Content-Type': asset.contentType,
    ETag: asset.etag,
  })
  if (asset.compressed) headers.set('Vary', 'Accept-Encoding')

  if (matchesEtag(request.headers.get('if-none-match'), asset.etag)) {
    return new Response(null, { status: 304, headers })
  }

  const compressed =
    asset.compressed && acceptsGzip(request.headers.get('accept-encoding'))
      ? asset.compressed
      : undefined
  const body = new Uint8Array(compressed ?? asset.bytes)
  if (compressed) headers.set('Content-Encoding', 'gzip')
  headers.set('Content-Length', String(body.byteLength))

  return new Response(request.method === 'HEAD' ? null : body, { headers })
}

function findStaticAsset(pathname: string, assets: Map<string, StaticAsset>) {
  if (pathname.includes('//') || pathname.includes('\\')) return undefined
  const segments = pathname.split('/')
  const decoded = segments.map((segment) => decodeURIComponent(segment))
  if (
    decoded.some(
      (segment) =>
        segment.includes('/') ||
        segment.includes('\\') ||
        segment.includes('\0') ||
        (segment.startsWith('.') && segment !== '.well-known') ||
        (process.platform === 'win32' && (segment.includes(':') || /[. ]$/.test(segment))),
    )
  ) {
    return undefined
  }

  const path = decoded.join('/')
  const candidates = path.endsWith('/')
    ? [`${path}index.html`]
    : extname(path)
      ? [path]
      : [path, `${path}.html`, `${path}/index.html`]
  return candidates.map((candidate) => assets.get(candidate)).find((asset) => asset !== undefined)
}

function parseRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return undefined
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (start >= size || (!match[1] && Number(match[2]) === 0)) return null
  if (start > end) return undefined
  return { start, end }
}

async function serveOnDemand(request: Request, asset: StaticAsset) {
  let handle: FileHandle
  try {
    handle = await open(asset.path, 'r')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
    throw error
  }
  let streaming = false
  try {
    const metadata = await handle.stat()
    if (!metadata.isFile() || metadata.dev !== asset.device || metadata.ino !== asset.inode) {
      return undefined
    }
    const file = Bun.file(handle.fd)
    const modified = new Date(Math.min(metadata.mtimeMs, Date.now()))
    modified.setMilliseconds(0)
    const rangeHeader = request.method === 'GET' ? request.headers.get('range') : null
    const range = rangeHeader?.startsWith('bytes=') ? rangeHeader : null
    const gzip = encodingQuality(request.headers.get('accept-encoding'), 'gzip')
    const brotli = encodingQuality(request.headers.get('accept-encoding'), 'br')
    const compressible = isCompressible(asset.contentType)
    const encoding =
      !range &&
      compressible &&
      metadata.size >= gzipMinimumBytes &&
      metadata.size <= 10 * 1024 * 1024
        ? brotli > 0 && brotli >= gzip
          ? 'br'
          : gzip > 0
            ? 'gzip'
            : undefined
        : undefined
    const etag = `W/"${metadata.size.toString(16)}-${Math.trunc(metadata.mtimeMs).toString(16)}${encoding ? `-${encoding}` : ''}"`
    const headers = new Headers({
      'Content-Type': asset.contentType,
      ETag: etag,
      'Last-Modified': modified.toUTCString(),
    })
    if (compressible) headers.set('Vary', 'Accept-Encoding')

    const ifMatch = request.headers.get('if-match')
    const ifUnmodifiedSince = request.headers.get('if-unmodified-since')
    if (
      (ifMatch !== null && ifMatch.trim() !== '*') ||
      (ifMatch === null &&
        ifUnmodifiedSince !== null &&
        modified.getTime() > Date.parse(ifUnmodifiedSince))
    ) {
      return new Response(null, { status: 412, headers })
    }
    const ifNoneMatch = request.headers.get('if-none-match')
    const ifModifiedSince = request.headers.get('if-modified-since')
    if (
      matchesEtag(ifNoneMatch, etag) ||
      (ifNoneMatch === null &&
        ifModifiedSince !== null &&
        modified.getTime() <= Date.parse(ifModifiedSince))
    ) {
      return new Response(null, { status: 304, headers })
    }

    if (!encoding) headers.set('Accept-Ranges', 'bytes')
    const ifRange = request.headers.get('if-range')
    const parsedRange =
      range && (!ifRange || ifRange === modified.toUTCString())
        ? parseRange(range, metadata.size)
        : undefined
    if (parsedRange === null) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${metadata.size}` },
      })
    }
    if (parsedRange) {
      headers.set('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${metadata.size}`)
      headers.set('Content-Length', String(parsedRange.end - parsedRange.start + 1))
      const body = streamFile(handle, file.slice(parsedRange.start, parsedRange.end + 1))
      streaming = true
      return new Response(body, { status: 206, headers })
    }
    if (encoding) {
      headers.set('Content-Encoding', encoding)
      if (request.method === 'HEAD') return new Response(null, { headers })
      const source: ReadableStream<BufferSource> = streamFile(handle, file)
      const body = source.pipeThrough(new CompressionStream(encoding === 'br' ? 'brotli' : 'gzip'))
      streaming = true
      return new Response(body, { headers })
    }
    headers.set('Content-Length', String(metadata.size))
    if (request.method === 'HEAD') return new Response(null, { headers })
    const body = streamFile(handle, file)
    streaming = true
    return new Response(body, { headers })
  } finally {
    if (!streaming) await handle.close()
  }
}

function streamFile(handle: FileHandle, file: Blob) {
  const reader = file.stream().getReader()
  let closing: Promise<void> | undefined
  const close = () => (closing ??= handle.close())
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      try {
        const result = await reader.read()
        if (result.done) {
          await close()
          controller.close()
        } else {
          controller.enqueue(result.value)
        }
      } catch (error) {
        try {
          await close()
        } finally {
          controller.error(error)
        }
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason)
      } finally {
        await close()
      }
    },
  })
}

export async function createRequestHandler(
  directory: string,
  fetchApp: (request: Request) => Response | Promise<Response>,
) {
  const assets = await preloadStaticAssets(directory)

  return async (
    request: Request,
    server: { requestIP: (request: Request) => { address: string } | null },
  ) => {
    const ip = server.requestIP(request)
    if (ip) Object.assign(request, { ip: ip.address.replace(/^::ffff:(?=\d+\.)/i, '') })
    if (request.method !== 'GET' && request.method !== 'HEAD') return fetchApp(request)
    let asset: StaticAsset | undefined
    try {
      asset = findStaticAsset(new URL(request.url).pathname, assets)
    } catch (error) {
      if (error instanceof URIError) return new Response('Bad Request', { status: 400 })
      throw error
    }
    if (!asset) return fetchApp(request)
    if (asset.preloaded) return servePreloaded(request, asset.preloaded)
    return (await serveOnDemand(request, asset)) ?? fetchApp(request)
  }
}

async function runMigrations() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('DATABASE_URL is required to start Picsail')

  const client = postgres(databaseUrl)
  try {
    const db = drizzle({ client })
    await migrateDatabase(db, migrationsDirectory)

    const adminEmails = (process.env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim())
      .filter(Boolean)

    if (adminEmails.length > 0) {
      const updatedUsers = await db
        .update(user)
        .set({ role: 'admin' })
        .where(inArray(user.email, adminEmails))
        .returning({ id: user.id })
      console.info(`Granted admin access to ${updatedUsers.length} configured account(s).`)
    }
  } finally {
    await client.end()
  }
}

async function main() {
  if (existsSync(localEnvFile)) process.loadEnvFile(localEnvFile)

  await runMigrations()

  const port = Number(process.env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535')
  }

  const app = (await import(/* @vite-ignore */ serverEntry.href)) as {
    default: { fetch: (request: Request) => Response | Promise<Response> }
  }
  const server = Bun.serve({
    hostname: '0.0.0.0',
    port,
    fetch: await createRequestHandler(clientDirectory, app.default.fetch),
  })

  console.info(`Picsail listening on ${server.url}`)
}

if (import.meta.main) await main()
