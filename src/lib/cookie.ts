const COOKIE_CHANGE_EVENT = 'picsail:cookie-change'
const COOKIE_SYNC_PREFIX = 'picsail:cookie-sync:'

export type CookieOptions = {
  maxAge?: number
  path?: string
  sameSite?: 'Strict' | 'Lax' | 'None'
  secure?: boolean
}

export function readCookie(cookies: string, name: string) {
  const prefix = `${encodeURIComponent(name)}=`
  const entry = cookies
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
  return entry === undefined ? undefined : decodeURIComponent(entry.slice(prefix.length))
}

export function serializeCookie(name: string, value: string, options: CookieOptions) {
  return [
    `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? '/'}`,
    options.maxAge === undefined ? undefined : `Max-Age=${options.maxAge}`,
    `SameSite=${options.sameSite ?? 'Lax'}`,
    options.secure ? 'Secure' : undefined,
  ]
    .filter((part) => part !== undefined)
    .join('; ')
}

export function subscribeToCookie(name: string, onChange: () => void) {
  function onCookieChange(event: Event) {
    if (event instanceof CustomEvent && event.detail === name) onChange()
  }

  function onStorage(event: StorageEvent) {
    if (event.key === `${COOKIE_SYNC_PREFIX}${encodeURIComponent(name)}`) onChange()
  }

  window.addEventListener(COOKIE_CHANGE_EVENT, onCookieChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(COOKIE_CHANGE_EVENT, onCookieChange)
    window.removeEventListener('storage', onStorage)
  }
}

export function writeCookie(name: string, value: string, options: CookieOptions) {
  // oxlint-disable-next-line unicorn/no-document-cookie
  document.cookie = serializeCookie(name, value, {
    ...options,
    secure: options.secure ?? location.protocol === 'https:',
  })
  window.dispatchEvent(new CustomEvent(COOKIE_CHANGE_EVENT, { detail: name }))
  try {
    localStorage.setItem(
      `${COOKIE_SYNC_PREFIX}${encodeURIComponent(name)}`,
      `${Date.now()}-${Math.random()}`,
    )
  } catch (error) {
    console.error('Could not synchronize cookie across tabs:', error)
  }
}
