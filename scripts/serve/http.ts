/**
 * Pure HTTP helpers for conditional requests, content negotiation, and ranges.
 */

const gzipMinimumBytes = 1024
const maxStreamCompressBytes = 10 * 1024 * 1024

/** Returns whether a MIME type is eligible for gzip/brotli. */
export function isCompressible(contentType: string) {
  const type = contentType.split(';', 1)[0]?.trim() ?? ''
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

/** Parses an Accept-Encoding quality value for a single encoding token. */
export function encodingQuality(header: string | null, encoding: string) {
  const encodings = new Map<string, number>()
  for (const part of header?.toLowerCase().split(',') ?? []) {
    const [name, ...parameters] = part.trim().split(';')
    const quality = parameters.find((parameter) => parameter.trim().startsWith('q='))
    encodings.set(name.trim(), Number(quality?.trim().slice(2) ?? 1))
  }
  return encodings.get(encoding) ?? encodings.get('*') ?? 0
}

/** Returns true when the client accepts gzip with a positive q-value. */
export function acceptsGzip(header: string | null) {
  return encodingQuality(header, 'gzip') > 0
}

/**
 * Chooses a response content encoding for on-demand streaming.
 * Ranges and non-compressible types skip compression.
 */
export function negotiateEncoding(
  accept: string | null,
  options: { readonly hasRange: boolean; readonly size: number; readonly compressible: boolean },
): 'br' | 'gzip' | undefined {
  if (options.hasRange || !options.compressible) return undefined
  if (options.size < gzipMinimumBytes || options.size > maxStreamCompressBytes) return undefined

  const gzip = encodingQuality(accept, 'gzip')
  const brotli = encodingQuality(accept, 'br')
  if (brotli > 0 && brotli >= gzip) return 'br'
  if (gzip > 0) return 'gzip'
  return undefined
}

/** Returns true when an If-None-Match / If-Match header matches the entity tag. */
export function matchesEtag(header: string | null, etag: string) {
  return (
    header?.split(',').some((candidate) => {
      const value = candidate.trim()
      return (
        value === '*' || value === etag || value.replace(/^W\//, '') === etag.replace(/^W\//, '')
      )
    }) ?? false
  )
}

/**
 * Evaluates If-Match / If-Unmodified-Since for a 412 Precondition Failed response.
 * If-Match takes precedence when present.
 */
export function failsPrecondition(
  ifMatch: string | null,
  ifUnmodifiedSince: string | null,
  etag: string,
  modified: Date,
) {
  if (ifMatch !== null) {
    return ifMatch.trim() !== '*' && !matchesEtag(ifMatch, etag)
  }
  return ifUnmodifiedSince !== null && modified.getTime() > Date.parse(ifUnmodifiedSince)
}

/** Evaluates If-None-Match / If-Modified-Since for a 304 Not Modified response. */
export function isNotModified(
  ifNoneMatch: string | null,
  ifModifiedSince: string | null,
  etag: string,
  modified: Date,
) {
  if (matchesEtag(ifNoneMatch, etag)) return true
  return (
    ifNoneMatch === null &&
    ifModifiedSince !== null &&
    modified.getTime() <= Date.parse(ifModifiedSince)
  )
}

/**
 * Parses a single `bytes=` Range header.
 * @returns `{ start, end }`, `null` for unsatisfiable ranges, or `undefined` when ignored.
 */
export function parseRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return undefined

  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (start >= size || (!match[1] && Number(match[2]) === 0)) return null
  if (start > end) return undefined
  return { start, end } as const
}

export { gzipMinimumBytes }
