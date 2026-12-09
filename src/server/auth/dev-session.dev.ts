import { APIError, createAuthEndpoint } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import * as z from 'zod'

export default function devSession() {
  return {
    id: 'dev-session',
    endpoints: {
      devSignIn: createAuthEndpoint.serverOnly(
        { method: 'POST', body: z.object({ userId: z.string().min(1) }) },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId)
          if (!user) throw new APIError('NOT_FOUND', { message: 'User not found.' })

          const session = await ctx.context.internalAdapter.createSession(
            user.id,
            true,
            { expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
            true,
          )
          if (!session) throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Session failed.' })
          await setSessionCookie(ctx, { session, user }, true)
          return ctx.json({ ok: true })
        },
      ),
    },
  }
}
