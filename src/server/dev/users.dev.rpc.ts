import { openapi } from '@orpc/openapi'
import { os } from '@orpc/server'
import { db } from '@/server/db'
import { user } from '@/server/db/schema/auth'
import assertLocalRequest from './local-only.dev'

export default os
  .meta(
    openapi({
      method: 'GET',
      path: '/dev/users',
      summary: 'List local accounts for development quick login',
      tags: ['Development'],
    }),
  )
  .handler(async () => {
    assertLocalRequest()
    return db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .orderBy(user.name)
  })
