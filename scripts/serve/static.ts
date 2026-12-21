import type { Stats } from 'node:fs'
import { extname, relative, sep } from 'node:path'
import {
  acceptsGzip,
  failsPrecondition,
  gzipMinimumBytes,
  isCompressible,
  isNotModified,
  matchesEtag,
  negotiateEncoding,
  parseRange,
} from './http'
import { formatMegabytes, log, logAssetTable, type AssetSummary } from './log'

const maxPreloadBytes = 5 * 1024 * 1024
const verboseAssets = (process.env.ASSET_PRELOAD_VERBOSE_LOGGING ?? 'true') !== 'false'

const mimeTypes: Readonly<Record<string, string>> = {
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
  readonly bytes: Uint8Array
  readonly compressed?: Uint8Array
  readonly etag: string
  readonly contentType: string
  readonly immutable: boolean
}

type StaticAsset = {
  readonly path: string
  readonly contentType: string
  readonly device: number
  readonly inode: number
  readonly preloaded?: PreloadedAsset
}

type PreloadResult = {
  readonly assets: ReadonlyMap<string, StaticAsset>
  readonly summaries: readonly AssetSummary[]
  readonly preloadedBytes: number
}

/** Dotfiles are hidden except the `.well-known` ACME / security path. */
function isHiddenPathSegment(segment: string) {
  return segment.startsWith('.') && segment !== '.well-known'
}

/**
 * Recursively lists public files under `directory`.
 * Skips hidden path segments other than `.well-known`.
 */
async function listFiles(directory: string): Promise<readonly string[]> {
  const paths: string[] = []
  for await (const path of new Bun.Glob('**/*').scan({
    cwd: directory,
    absolute: true,
    onlyFiles: true,
    dot: true,
  })) {
    const parts = relative(directory, path).split(sep)
    if (parts.some(isHiddenPathSegment)) continue
    paths.push(path)
  }
  return paths
}

/**
 * Builds an in-memory index of static files.
 * Non-empty files up to {@link maxPreloadBytes} are loaded (and optionally gzipped) at startup;
 * larger files are served on demand with inode/device checks.
 */
async function preloadStaticAssets(directory: string): Promise<PreloadResult> {
  const paths = await listFiles(directory)
  const entries = await Promise.all(
    paths.map(async (path) => {
      const relativePath = relative(directory, path).split(sep).join('/')
      const route = `/${relativePath}`
      const file = Bun.file(path)
      const metadata = await file.stat()
      const contentType = mimeTypes[extname(path).toLowerCase()] ?? file.type
      const base = {
        path,
        contentType,
        device: metadata.dev,
        inode: metadata.ino,
      } as const

      if (metadata.size === 0) {
        return { route, asset: base, summary: undefined, bytes: 0 }
      }

      if (metadata.size > maxPreloadBytes) {
        return {
          route,
          asset: base,
          summary: {
            route,
            size: metadata.size,
            contentType,
            preloaded: false,
          } satisfies AssetSummary,
          bytes: 0,
        }
      }

      const bytes = await file.bytes()
      const compressed =
        bytes.byteLength >= gzipMinimumBytes && isCompressible(contentType)
          ? Bun.gzipSync(bytes)
          : undefined
      const digest = new Bun.CryptoHasher('sha1').update(bytes).digest('hex')
      const preloaded: PreloadedAsset = {
        bytes,
        compressed,
        etag: `W/"${digest}-${bytes.byteLength}"`,
        contentType,
        immutable: relativePath.startsWith('assets/'),
      }

      return {
        route,
        asset: { ...base, preloaded },
        summary: {
          route,
          size: bytes.byteLength,
          gzipSize: compressed?.byteLength,
          contentType,
          preloaded: true,
        } satisfies AssetSummary,
        bytes: bytes.byteLength,
      }
    }),
  )

  return {
    assets: new Map(entries.map(({ route, asset }) => [route, asset])),
    summaries: entries.flatMap(({ summary }) => (summary ? [summary] : [])),
    preloadedBytes: entries.reduce((total, entry) => total + entry.bytes, 0),
  }
}

/** Serves a preloaded asset with ETag, optional gzip, and cache headers. */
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

/**
 * Resolves a request pathname to an indexed asset.
 * Rejects traversal, null bytes, and hidden segments; supports extensionless HTML aliases.
 */
function findStaticAsset(pathname: string, assets: ReadonlyMap<string, StaticAsset>) {
  if (pathname.includes('//') || pathname.includes('\\')) return undefined

  const decoded = pathname.split('/').map((segment) => decodeURIComponent(segment))
  if (
    decoded.some(
      (segment) =>
        segment.includes('/') ||
        segment.includes('\\') ||
        segment.includes('\0') ||
        isHiddenPathSegment(segment) ||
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

/** Truncates milliseconds for Last-Modified / If-Range comparisons. */
function truncateToSeconds(timeMs: number) {
  return new Date(Math.trunc(Math.min(timeMs, Date.now()) / 1000) * 1000)
}

/**
 * Serves a non-preloaded file from disk with range, compression, and conditional support.
 * Returns `undefined` when the indexed inode no longer matches (replaced file).
 */
async function serveOnDemand(request: Request, asset: StaticAsset) {
  const file = Bun.file(asset.path)
  let metadata: Stats
  try {
    metadata = await file.stat()
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
    throw error
  }
  if (!metadata.isFile() || metadata.dev !== asset.device || metadata.ino !== asset.inode) {
    return undefined
  }

  const modified = truncateToSeconds(metadata.mtimeMs)
  const rangeHeader = request.method === 'GET' ? request.headers.get('range') : null
  const range = rangeHeader?.startsWith('bytes=') ? rangeHeader : null
  const compressible = isCompressible(asset.contentType)
  const encoding = negotiateEncoding(request.headers.get('accept-encoding'), {
    hasRange: Boolean(range),
    size: metadata.size,
    compressible,
  })
  const etag = `W/"${metadata.size.toString(16)}-${Math.trunc(metadata.mtimeMs).toString(16)}${encoding ? `-${encoding}` : ''}"`
  const headers = new Headers({
    'Content-Type': asset.contentType,
    ETag: etag,
    'Last-Modified': modified.toUTCString(),
  })
  if (compressible) headers.set('Vary', 'Accept-Encoding')

  if (
    failsPrecondition(
      request.headers.get('if-match'),
      request.headers.get('if-unmodified-since'),
      etag,
      modified,
    )
  ) {
    return new Response(null, { status: 412, headers })
  }
  if (
    isNotModified(
      request.headers.get('if-none-match'),
      request.headers.get('if-modified-since'),
      etag,
      modified,
    )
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
    return new Response(
      request.method === 'HEAD' ? null : file.slice(parsedRange.start, parsedRange.end + 1),
      { status: 206, headers },
    )
  }
  if (encoding) {
    headers.set('Content-Encoding', encoding)
    if (request.method === 'HEAD') return new Response(null, { headers })
    const body = file
      .stream()
      .pipeThrough(new CompressionStream(encoding === 'br' ? 'brotli' : 'gzip'))
    return new Response(body, { headers })
  }
  headers.set('Content-Length', String(metadata.size))
  if (request.method === 'HEAD') return new Response(null, { headers })
  return new Response(file, { headers })
}

function attachClientIp(
  request: Request,
  server: { requestIP: (request: Request) => { address: string } | null },
) {
  const ip = server.requestIP(request)
  if (!ip) return
  Object.assign(request, { ip: ip.address.replace(/^::ffff:(?=\d+\.)/i, '') })
}

/**
 * Builds the production fetch handler: indexed static assets first, then the app.
 * @param directory - Absolute path to `dist/client`.
 * @param fetchApp - TanStack Start (or test) fallback handler.
 */
export async function createRequestHandler(
  directory: string,
  fetchApp: (request: Request) => Response | Promise<Response>,
) {
  log.info(`Loading static assets from ${directory}...`)
  if (verboseAssets) {
    console.info(`   Max preload size: ${formatMegabytes(maxPreloadBytes)}`)
  }

  const { assets, summaries, preloadedBytes } = await preloadStaticAssets(directory)
  const preloaded = summaries.filter((file) => file.preloaded)
  const onDemand = summaries.filter((file) => !file.preloaded)

  if (verboseAssets) {
    logAssetTable('📁 Preloaded into memory:', preloaded)
    logAssetTable('💾 Served on-demand:', onDemand)
    console.info()
  }

  if (preloaded.length > 0) {
    log.success(
      `Preloaded ${String(preloaded.length)} files (${formatMegabytes(preloadedBytes)}) into memory`,
    )
  } else {
    log.info('No files preloaded into memory')
  }
  if (onDemand.length > 0) {
    log.info(`${String(onDemand.length)} files will be served on-demand`)
  }

  return async (
    request: Request,
    server: { requestIP: (request: Request) => { address: string } | null },
  ) => {
    attachClientIp(request, server)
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
