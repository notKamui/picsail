/** Shared HTTP helpers for the production static preload layer. */

export const gzipMinimumBytes = 1024

export function isCompressible(contentType: string) {
  return (
    contentType.startsWith('text/') ||
    contentType === 'application/javascript; charset=utf-8' ||
    contentType === 'application/json; charset=utf-8' ||
    contentType === 'image/svg+xml'
  )
}

export function acceptsGzip(header: string | null) {
  return (
    header?.split(',').some((encoding) => {
      const [name, ...parameters] = encoding.trim().toLowerCase().split(';')
      const quality = parameters.find((parameter) => parameter.trim().startsWith('q='))
      return (name === 'gzip' || name === '*') && Number(quality?.trim().slice(2) ?? 1) > 0
    }) ?? false
  )
}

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
