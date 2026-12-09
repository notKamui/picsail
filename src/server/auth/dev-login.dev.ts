import * as z from 'zod'
import { auth } from '@/server/auth'
import { db } from '@/server/db'
import { user } from '@/server/db/schema/auth'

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
      const users = await db
        .select({ id: user.id, name: user.name, email: user.email })
        .from(user)
        .orderBy(user.name)
      return Response.json(users)
    }

    const input = await readUserId(request)
    if (input.error) return input.error
    return await auth.api.devSignIn({ body: { userId: input.userId }, asResponse: true })
  } catch (error) {
    console.error('[dev-login] Request failed:', error)
    return Response.json({ error: 'Dev login failed.' }, { status: 500 })
  }
}
