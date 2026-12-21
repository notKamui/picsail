import { inArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { migrateDatabase } from '../../src/server/db/migrate'
import { user } from '../../src/server/db/schema/auth'
import { formatMegabytes, log } from './log'

export const multipartOverheadBytes = 64 * 1024
export const defaultMaxUploadBytes = 20 * 1024 * 1024

/**
 * Parses a positive integer from an environment string.
 * @param value - Raw env value; empty/undefined uses `fallback`.
 * @param fallback - Default when unset.
 * @param name - Variable name used in error messages.
 */
export function parsePositiveInt(value: string | undefined, fallback: number, name: string) {
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer`)
  }
  return parsed
}

/** TanStack Start production server module shape expected from `dist/server/server.js`. */
export type ServerApp = {
  readonly default: {
    readonly fetch: (request: Request) => Response | Promise<Response>
  }
}

function isFetchHandler(
  value: unknown,
): value is (request: Request) => Response | Promise<Response> {
  return typeof value === 'function'
}

/**
 * Narrows a dynamic import to {@link ServerApp}.
 * @param value - Module namespace returned by `import(serverEntry)`.
 */
export function assertServerApp(value: unknown): asserts value is ServerApp {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('default' in value) ||
    typeof value.default !== 'object' ||
    value.default === null ||
    !('fetch' in value.default) ||
    !isFetchHandler(value.default.fetch)
  ) {
    throw new Error(
      'import-server: dist/server/server.js must default-export `{ fetch(request) }`; run bun run build',
    )
  }
}

/**
 * Ensures the client directory exists, then loads and type-asserts the server entry.
 * @param serverEntry - Absolute path to `dist/server/server.js`.
 * @param clientDirectory - Absolute path to `dist/client`.
 * @returns The validated TanStack Start server module.
 */
export async function assertBuildOutput(
  serverEntry: string,
  clientDirectory: string,
): Promise<ServerApp> {
  if (!(await Bun.file(serverEntry).exists())) {
    throw new Error(`import-server: missing ${serverEntry}; run bun run build`)
  }

  const client = Bun.file(clientDirectory)
  try {
    const stats = await client.stat()
    if (!stats.isDirectory()) {
      throw new Error(`import-server: ${clientDirectory} is not a directory; run bun run build`)
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('import-server:')) throw error
    throw new Error(`import-server: missing ${clientDirectory}; run bun run build`, {
      cause: error,
    })
  }

  const app: unknown = await import(serverEntry)
  assertServerApp(app)
  return app
}

/**
 * Applies Drizzle migrations and grants admin roles listed in `ADMIN_EMAILS`.
 * @param migrationsDirectory - Absolute path to the `.drizzle` folder.
 * @throws If `DATABASE_URL` is missing.
 */
export async function runMigrations(migrationsDirectory: string) {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('migrations: DATABASE_URL is required to start Picsail')

  const client = postgres(databaseUrl)
  try {
    const db = drizzle({ client })
    await migrateDatabase(db, migrationsDirectory)

    const adminEmails = (process.env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim())
      .filter(Boolean)

    if (adminEmails.length === 0) return

    const updatedUsers = await db
      .update(user)
      .set({ role: 'admin' })
      .where(inArray(user.email, adminEmails))
      .returning({ id: user.id })
    const message = `Admin grant: updated ${updatedUsers.length} / configured ${adminEmails.length}`
    if (updatedUsers.length === 0) log.warning(message)
    else log.success(message)
  } finally {
    await client.end()
  }
}

/** Creates the S3 bucket when missing and installs the image-cache lifecycle rule. */
export async function ensureStorage() {
  log.info('Initializing S3 bucket...')
  const { ensureBucket } = await import('../../src/server/storage')
  await ensureBucket()
  log.success('S3 bucket is ready')
}

/**
 * Loads a project `.env` without overriding variables already set in the process.
 * @param envFile - Absolute path to the env file.
 */
export async function loadLocalEnv(envFile: string) {
  if (await Bun.file(envFile).exists()) {
    process.loadEnvFile(envFile)
  }
}

/**
 * Registers a one-shot graceful shutdown for SIGTERM / SIGINT.
 * @param server - Active `Bun.serve` instance.
 */
export function registerShutdown(server: { stop: (force?: boolean) => Promise<void> }) {
  let shuttingDown = false

  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    log.info(`Received ${signal}, shutting down...`)
    try {
      await server.stop()
      log.success('Server stopped')
    } catch (error) {
      log.error(`Shutdown failed: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
  }

  process.once('SIGTERM', () => void shutdown('SIGTERM'))
  process.once('SIGINT', () => void shutdown('SIGINT'))
}

/** Logs the startup banner with port and upload limit. */
export function logStartupBanner(port: number, maxUploadBytes: number) {
  log.header('Starting Picsail')
  log.info(`Port ${String(port)} · upload limit ${formatMegabytes(maxUploadBytes)}`)
}
