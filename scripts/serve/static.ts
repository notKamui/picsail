/**
 * In-memory preload of `dist/client` assets for the production srvx middleware stack.
 * Large / empty files are left to `staticMiddleware`; hidden paths (except `.well-known`)
 * are skipped at index time.
 */
import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, relative, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { FastResponse, type ServerMiddleware } from 'srvx'
import { acceptsGzip, gzipMinimumBytes, isCompressible, matchesEtag } from './http'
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

type PreloadResult = {
  readonly assets: Map<string, PreloadedAsset>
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
async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const paths: string[] = []

  for (const entry of entries) {
    if (isHiddenPathSegment(entry.name)) continue
    const path = `${directory}${sep}${entry.name}`
    if (entry.isDirectory()) paths.push(...(await listFiles(path)))
    else if (entry.isFile()) paths.push(path)
  }

  return paths
}

/**
 * Builds an in-memory index of static files.
 * Non-empty files up to {@link maxPreloadBytes} are loaded (and optionally gzipped) at startup.
 */
async function preloadStaticAssets(directory: string): Promise<PreloadResult> {
  const assets = new Map<string, PreloadedAsset>()
  const summaries: AssetSummary[] = []
  let preloadedBytes = 0

  for (const path of await listFiles(directory)) {
    const fileStat = await stat(path)
    const relativePath = relative(directory, path).split(sep).join('/')
    const route = `/${relativePath}`
    const contentType = mimeTypes[extname(path).toLowerCase()] ?? 'application/octet-stream'

    if (fileStat.size === 0) continue

    if (fileStat.size > maxPreloadBytes) {
      summaries.push({ route, size: fileStat.size, contentType, preloaded: false })
      continue
    }

    const file = await readFile(path)
    const bytes = new Uint8Array(file)
    const compressed =
      bytes.byteLength >= gzipMinimumBytes && isCompressible(contentType)
        ? gzipSync(bytes)
        : undefined
    const digest = createHash('sha1').update(bytes).digest('hex')

    assets.set(route, {
      bytes,
      compressed,
      etag: `W/"${digest}-${bytes.byteLength}"`,
      contentType,
      immutable: relativePath.startsWith('assets/'),
    })
    preloadedBytes += bytes.byteLength
    summaries.push({
      route,
      size: bytes.byteLength,
      gzipSize: compressed?.byteLength,
      contentType,
      preloaded: true,
    })
  }

  return { assets, summaries, preloadedBytes }
}

function preloadMiddleware(assets: Map<string, PreloadedAsset>): ServerMiddleware {
  return (request, next) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return next()

    const asset = assets.get(new URL(request.url).pathname)
    if (!asset) return next()

    const headers = new Headers({
      'Cache-Control': asset.immutable
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600',
      'Content-Type': asset.contentType,
      ETag: asset.etag,
    })
    if (asset.compressed) headers.set('Vary', 'Accept-Encoding')

    if (matchesEtag(request.headers.get('if-none-match'), asset.etag)) {
      return new FastResponse(null, { status: 304, headers })
    }

    const compressed =
      asset.compressed && acceptsGzip(request.headers.get('accept-encoding'))
        ? asset.compressed
        : undefined
    const body = new Uint8Array(compressed ?? asset.bytes)
    if (compressed) headers.set('Content-Encoding', 'gzip')
    headers.set('Content-Length', String(body.byteLength))

    return new FastResponse(request.method === 'HEAD' ? null : body, { headers })
  }
}

/**
 * Indexes `clientDirectory`, logs the preload table when verbose, and returns the middleware.
 * @param clientDirectory - Absolute path to Vite's `dist/client` output.
 */
export async function createPreloadMiddleware(clientDirectory: string): Promise<ServerMiddleware> {
  log.info(`Loading static assets from ${clientDirectory}...`)
  if (verboseAssets) {
    console.info(`   Max preload size: ${formatMegabytes(maxPreloadBytes)}`)
  }

  const { assets, summaries, preloadedBytes } = await preloadStaticAssets(clientDirectory)
  const preloaded = summaries.filter((file) => file.preloaded)
  if (verboseAssets) {
    logAssetTable('📁 Preloaded into memory:', preloaded)
  }
  log.success(
    `Preloaded ${String(preloaded.length)} files (${formatMegabytes(preloadedBytes)}) into memory`,
  )

  return preloadMiddleware(assets)
}
