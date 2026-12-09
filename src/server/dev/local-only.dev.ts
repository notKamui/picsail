import { ORPCError } from '@orpc/server'
import { getRequest, getRequestIP } from '@tanstack/react-start/server'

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
    const origin = request.headers.get('origin')
    if (origin === null) return request.method !== 'POST'
    return new URL(origin).host.toLowerCase() === host.toLowerCase()
  } catch {
    return false
  }
}

/**
 * Restricts development procedures to same-origin requests from the loopback interface.
 * @throws FORBIDDEN when the peer, host or origin is not local.
 */
export default function assertLocalRequest() {
  if (!isLocalRequest(getRequest(), getRequestIP())) {
    throw new ORPCError('FORBIDDEN', { message: 'Dev login is available only from localhost.' })
  }
}
