import type { AnyRelations } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'

/**
 * Applies pending Drizzle migrations from `migrationsFolder`.
 * @param db - Postgres Drizzle client.
 * @param migrationsFolder - Absolute path to the `.drizzle` migrations directory.
 */
export async function migrateDatabase<TRelations extends AnyRelations>(
  db: PostgresJsDatabase<TRelations>,
  migrationsFolder: string,
) {
  console.info('[INFO] Applying database migrations...')
  await migrate(db, { migrationsFolder })
  console.info('[SUCCESS] Database migrations are up to date')
}
