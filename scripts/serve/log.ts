/**
 * Startup and diagnostics logging for the production Bun server.
 * Mirrors the TanStack Start Bun example: tagged levels and optional Vite-like tables.
 */

export const log = {
  info: (message: string) => console.info(`[INFO] ${message}`),
  success: (message: string) => console.info(`[SUCCESS] ${message}`),
  warning: (message: string) => console.warn(`[WARNING] ${message}`),
  error: (message: string) => console.error(`[ERROR] ${message}`),
  header: (message: string) => console.info(`\n${message}\n`),
}

/** Formats a byte count as a fixed-width kilobyte string for asset tables. */
export function formatKilobytes(bytes: number) {
  const kb = bytes / 1024
  return `${(kb < 100 ? kb.toFixed(2) : kb.toFixed(1)).padStart(7)} kB`
}

/** Formats a byte count as a megabyte string for summaries. */
export function formatMegabytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

export type AssetSummary = {
  readonly route: string
  readonly size: number
  readonly gzipSize?: number
  readonly contentType: string
  readonly preloaded: boolean
}

/**
 * Prints a Vite-like asset table (path │ size │ gzip) for verbose preload logging.
 * @param title - Section heading printed above the table.
 * @param files - Asset rows to list; empty input is a no-op.
 */
export function logAssetTable(title: string, files: readonly AssetSummary[]) {
  if (files.length === 0) return

  const maxPath = Math.min(Math.max(...files.map((file) => file.route.length)), 60)
  const sorted = [...files]
  sorted.sort((left, right) => left.route.localeCompare(right.route))

  console.info(`\n${title}`)
  console.info(`${'Path'.padEnd(maxPath)} │ Size      │ Gzip`)
  for (const file of sorted) {
    const path = file.route.padEnd(maxPath)
    const size = formatKilobytes(file.size)
    const gzip = file.gzipSize === undefined ? '      —' : formatKilobytes(file.gzipSize)
    console.info(`${path} │ ${size} │ ${gzip}`)
  }
}
