/**
 * Picsail production entrypoint (Node + srvx).
 *
 * Loads env, migrates the database, ensures S3, indexes static assets, then
 * serves TanStack Start behind a preload layer and srvx static middleware.
 *
 * Path constants live here so `import.meta.url` resolves for both
 * `scripts/serve.ts` and the bundled `dist/serve.js`.
 */
import { fileURLToPath } from 'node:url'
import { serve } from 'srvx'
import { BodyTooLargeError } from 'srvx/body-limit'
import { patchGlobalRequest } from 'srvx/node'
import { staticMiddleware } from 'srvx/static'
import {
  assertBuildOutput,
  defaultMaxUploadBytes,
  ensureStorage,
  loadLocalEnv,
  logStartupBanner,
  multipartOverheadBytes,
  parsePositiveInt,
  runMigrations,
} from './serve/bootstrap'
import { log } from './serve/log'
import { createPreloadMiddleware } from './serve/static'

const clientDirectory = fileURLToPath(new URL('../dist/client/', import.meta.url))
const serverEntry = new URL('../dist/server/server.js', import.meta.url)
const migrationsDirectory = fileURLToPath(new URL('../.drizzle/', import.meta.url))
const localEnvFile = fileURLToPath(new URL('../.env', import.meta.url))

async function main() {
  loadLocalEnv(localEnvFile)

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

  patchGlobalRequest()
  const server = serve({
    hostname: '0.0.0.0',
    port,
    silent: true,
    gracefulShutdown: true,
    maxRequestBodySize: maxUploadBytes + multipartOverheadBytes,
    middleware: [
      await createPreloadMiddleware(clientDirectory),
      staticMiddleware({ dir: clientDirectory, etag: true, compress: true }),
    ],
    fetch: app.default.fetch,
    error(error) {
      if (error instanceof BodyTooLargeError) {
        return new Response(error.statusText, { status: error.status })
      }
      log.error(`Uncaught server error: ${error instanceof Error ? error.message : String(error)}`)
      return new Response('Internal Server Error', { status: 500 })
    },
  })

  await server.ready()
  log.success(`Server listening on ${String(server.url)}`)
}

try {
  await main()
} catch (error) {
  log.error(`Failed to start server: ${error instanceof Error ? error.message : String(error)}`)
  throw error
}
