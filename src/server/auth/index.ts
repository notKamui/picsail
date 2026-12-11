import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import { createServerOnlyFn } from '@tanstack/react-start'
import { betterAuth } from 'better-auth'
import { admin } from 'better-auth/plugins'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { env } from '@/lib/env/server'
import { db } from '@/server/db'
import { account, session, user, verification } from '@/server/db/schema/auth'
import devSession from './dev-session.dev'

export const auth = createServerOnlyFn(() =>
  betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user, session, account, verification },
    }),
    baseURL: env.BASE_URL,
    emailAndPassword: {
      enabled: true,
    },
    plugins: [
      admin(),
      tanstackStartCookies(),
      ...(import.meta.env.PICSAIL_DEV ? [devSession()] : []),
    ],
    advanced: {
      database: {
        joins: true,
      },
    },
  }),
)()
