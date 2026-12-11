import { createServerOnlyFn } from '@tanstack/react-start'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { env } from '@/lib/env/server'
import { authRelations } from '@/server/db/schema/auth'
import { fileRelations } from '@/server/db/schema/file'

export const db = createServerOnlyFn(() =>
  drizzle({
    client: postgres(env.DATABASE_URL),
    relations: { ...fileRelations, ...authRelations },
    jit: true,
  }),
)()

export * from './utils'
