import { resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { migrateDatabase } from '../src/server/db/migrate.ts'
import { createDevStartupPlugin } from './dev-server-start.ts'

export const migrateDatabasePlugin = createDevStartupPlugin(
  'migrate-database',
  async ({ server, loadModule }) => {
    const { env } = await loadModule('/src/lib/env/server.ts')
    const client = postgres(env.DATABASE_URL)
    try {
      await migrateDatabase(drizzle({ client }), resolve(server.config.root, '.drizzle'))
    } finally {
      await client.end()
    }
  },
)
