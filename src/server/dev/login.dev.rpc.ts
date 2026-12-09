import { openapi } from '@orpc/openapi'
import { ORPCError } from '@orpc/server'
import { APIError } from 'better-auth/api'
import * as z from 'zod'
import { auth } from '@/server/auth'
import localProcedure from './local-only.dev'

export default localProcedure
  .meta(
    openapi({
      method: 'POST',
      path: '/dev/login',
      summary: 'Sign in as an existing local account for development',
      tags: ['Development'],
    }),
  )
  .input(z.object({ userId: z.string().min(1) }))
  .handler(async ({ input }) => {
    try {
      await auth.api.devSignIn({ body: { userId: input.userId } })
    } catch (error) {
      if (error instanceof APIError && error.status === 'NOT_FOUND') {
        throw new ORPCError('NOT_FOUND', { message: 'User not found.' })
      }
      throw error
    }
    return { ok: true }
  })
