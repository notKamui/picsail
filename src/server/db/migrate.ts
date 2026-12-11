import type { AnyRelations } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'

export async function migrateDatabase<TRelations extends AnyRelations>(
  db: PostgresJsDatabase<TRelations>,
  migrationsFolder: string,
) {
  console.info('[database] Applying migrations...')
  await migrate(db, { migrationsFolder })
  console.info('[database] Migrations are up to date.')
}
