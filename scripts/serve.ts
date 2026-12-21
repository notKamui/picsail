/**
 * Picsail production entrypoint for Bun.
 *
 * Loads env, migrates the database, ensures S3, indexes static assets, then
 * serves TanStack Start behind a security-aware static layer.
 *
 * Path constants use `../dist/...` from this file so they resolve correctly both
 * when running `scripts/serve.ts` and the bundled `dist/serve.js`.
 */
import { join } from 'node:path'
import {
  assertBuildOutput,
  defaultMaxUploadBytes,
  ensureStorage,
  loadLocalEnv,
  logStartupBanner,
  multipartOverheadBytes,
  parsePositiveInt,
  registerShutdown,
  runMigrations,
} from './serve/bootstrap'
import { log } from './serve/log'
import { createRequestHandler } from './serve/static'

const clientDirectory = join(import.meta.dir, '../dist/client')
const serverEntry = join(import.meta.dir, '../dist/server/server.js')
const migrationsDirectory = join(import.meta.dir, '../.drizzle')
const localEnvFile = join(import.meta.dir, '../.env')

async function main() {
  await loadLocalEnv(localEnvFile)

  const port = parsePositiveInt(process.env.PORT, 3000, 'PORT')
  if (port > 65_535) throw new Error('PORT must be an integer between 1 and 65535')

  const maxUploadBytes = parsePositiveInt(
    process.env.MAX_UPLOAD_BYTES,
    defaultMaxUploadBytes,
    'MAX_UPLOAD_BYTES',
  )

  logStartupBanner(port, maxUploadBytes)

  log.info('Loading build output...')
  const app = await assertBuildOutput(serverEntry, clientDirectory)
  log.success('Application handler initialized')

  await runMigrations(migrationsDirectory)
  await ensureStorage()

  const server = Bun.serve({
    hostname: '0.0.0.0',
    port,
    // Uploads, Sharp, and SSR can exceed Bun's 10s default before writing bytes.
    idleTimeout: 0,
    maxRequestBodySize: maxUploadBytes + multipartOverheadBytes,
    fetch: await createRequestHandler(clientDirectory, app.default.fetch),
    error(error) {
      log.error(`Uncaught server error: ${error instanceof Error ? error.message : String(error)}`)
      return new Response('Internal Server Error', { status: 500 })
    },
  })

  log.success(`Server listening on ${String(server.url)}`)
  registerShutdown(server)
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    log.error(`Failed to start server: ${error instanceof Error ? error.message : String(error)}`)
    throw error
  }
}
