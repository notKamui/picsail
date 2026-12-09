import { eq } from 'drizzle-orm'
import * as z from 'zod'
import { env } from '@/lib/env/server'
import { auth } from '@/server/auth'
import { db } from '@/server/db'
import { user } from '@/server/db/schema/auth'

const DEV_ADMIN = {
  email: 'dev-admin@example.test',
  password: 'picsail-dev-password',
  name: 'Development Login Admin',
}

let adminReady: Promise<void> | undefined

function ensureAdmin() {
  adminReady ??= (async () => {
    const existing = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, DEV_ADMIN.email))
    if (existing.length === 0) await auth.api.signUpEmail({ body: DEV_ADMIN })
    await db.update(user).set({ role: 'admin' }).where(eq(user.email, DEV_ADMIN.email))
  })().catch((error: unknown) => {
    adminReady = undefined
    throw error
  })
  return adminReady
}

function isLocalRequest(request: Request, address: string | undefined) {
  if (
    !address ||
    (address !== '::1' && !address.startsWith('127.') && !address.startsWith('::ffff:127.'))
  ) {
    return false
  }
  const host = request.headers.get('host')
  if (!host) return false
  try {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(`http://${host}`).hostname)) {
      return false
    }
    if (request.method === 'POST') {
      const origin = request.headers.get('origin')
      return origin !== null && new URL(origin).host.toLowerCase() === host.toLowerCase()
    }
    return true
  } catch {
    return false
  }
}

async function readUserId(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return { error: Response.json({ error: 'Invalid request body.' }, { status: 400 }) }

  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > 4096) {
      await reader.cancel()
      return { error: Response.json({ error: 'Request body is too large.' }, { status: 413 }) }
    }
    chunks.push(value)
  }

  let body: unknown
  try {
    body = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) as unknown
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return { error: Response.json({ error: 'Invalid request body.' }, { status: 400 }) }
  }
  const result = z.object({ userId: z.string().min(1) }).safeParse(body)
  if (!result.success) {
    return { error: Response.json({ error: 'Choose a valid user.' }, { status: 400 }) }
  }
  return { userId: result.data.userId }
}

async function signInAs(userId: string) {
  const origin = new URL(env.BASE_URL)
  const signIn = await auth.handler(
    new Request(new URL('/api/auth/sign-in/email', origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin.origin },
      body: JSON.stringify({ email: DEV_ADMIN.email, password: DEV_ADMIN.password }),
    }),
  )
  if (!signIn.ok) throw new Error(`Dev admin sign-in failed (${signIn.status}).`)

  const cookies = signIn.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';', 1)[0])
    .join('; ')
  const impersonation = await auth.handler(
    new Request(new URL('/api/auth/admin/impersonate-user', origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin.origin, Cookie: cookies },
      body: JSON.stringify({ userId }),
    }),
  )
  if (!impersonation.ok) {
    throw new Error(
      `Could not sign in as the selected user (${impersonation.status}): ${await impersonation.text()}`,
    )
  }
  const headers = new Headers()
  for (const cookie of impersonation.headers.getSetCookie()) headers.append('Set-Cookie', cookie)
  return Response.json(await impersonation.json(), { headers })
}

export default async function handleDevLogin(request: Request, address: string | undefined) {
  if (!isLocalRequest(request, address)) {
    return Response.json({ error: 'Dev login is available only from localhost.' }, { status: 403 })
  }

  const isUsers = new URL(request.url).pathname.endsWith('/users')
  if (request.method !== (isUsers ? 'GET' : 'POST')) {
    return Response.json(
      { error: 'Method not allowed.' },
      { status: 405, headers: { Allow: isUsers ? 'GET' : 'POST' } },
    )
  }

  try {
    if (isUsers) {
      await ensureAdmin()
      const users = await db
        .select({ id: user.id, name: user.name, email: user.email })
        .from(user)
        .orderBy(user.name)
      return Response.json(users)
    }

    const input = await readUserId(request)
    if (input.error) return input.error
    await ensureAdmin()
    return await signInAs(input.userId)
  } catch (error) {
    console.error('[dev-login] Request failed:', error)
    return Response.json({ error: 'Dev login failed.' }, { status: 500 })
  }
}
