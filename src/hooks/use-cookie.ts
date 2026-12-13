import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { readCookie, subscribeToCookie, writeCookie, type CookieOptions } from '@/lib/cookie'

/**
 * The server value must match the cookie value rendered on the server.
 * Deserializers should return immutable values and report invalid input.
 */
export function useCookie<T>(
  name: string,
  serverValue: T | undefined,
  {
    serialize,
    deserialize,
    maxAge,
    path,
    sameSite,
    secure,
  }: CookieOptions & {
    serialize: (value: T) => string
    deserialize: (value: string) => T
  },
) {
  const getSnapshot = useCallback(() => readCookie(document.cookie, name), [name])
  const getServerSnapshot = useCallback(
    () => (serverValue === undefined ? undefined : serialize(serverValue)),
    [serverValue, serialize],
  )
  const subscribe = useCallback((onChange: () => void) => subscribeToCookie(name, onChange), [name])
  const rawValue = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const value = useMemo(
    () => (rawValue === undefined ? undefined : deserialize(rawValue)),
    [rawValue, deserialize],
  )

  const setValue = useCallback(
    (nextValue: T) => {
      writeCookie(name, serialize(nextValue), {
        maxAge,
        path,
        sameSite,
        secure,
      })
    },
    [name, maxAge, path, sameSite, secure, serialize],
  )

  return [value, setValue] as const
}
