/**
 * Production boot helpers: env, build output checks, migrations, and S3.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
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
      'import-server: dist/server/server.js must default-export `{ fetch(request) }`; run vp build',
    )
  }
}

/**
 * Ensures the client directory and server entry exist, then loads the server module.
 * @param serverEntry - Absolute `file:` URL to `dist/server/server.js`.
 * @param clientDirectory - Absolute path to `dist/client`.
 * @returns The validated TanStack Start server module.
 */
export async function assertBuildOutput(
  serverEntry: URL,
  clientDirectory: string,
): Promise<ServerApp> {
  const serverPath = fileURLToPath(serverEntry)
  if (!existsSync(serverPath)) {
    throw new Error(`import-server: missing ${serverPath}; run vp build`)
  }
  if (!existsSync(clientDirectory)) {
    throw new Error(`import-server: missing ${clientDirectory}; run vp build`)
  }

  const app: unknown = await import(/* @vite-ignore */ serverEntry.href)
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
export function loadLocalEnv(envFile: string) {
  if (existsSync(envFile)) process.loadEnvFile(envFile)
}

/** Logs the startup banner with port and upload limit. */
export function logStartupBanner(port: number, maxUploadBytes: number) {
  log.header('Starting Picsail')
  log.info(`Port ${String(port)} · upload limit ${formatMegabytes(maxUploadBytes)}`)
}
