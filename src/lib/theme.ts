import { readCookie, subscribeToCookie, writeCookie } from '@/lib/cookie'

export const THEME_COOKIE = 'picsail-theme'
const THEME_CHANGE_EVENT = 'picsail:theme-change'
const THEME_MAX_AGE = 60 * 60 * 24 * 365

export function applyInitialTheme(cookieName: string) {
  const preference = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1)
  const dark =
    preference === 'dark' ||
    (preference !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
}

// Keep this independent of bundled function serialization so SSR and hydration agree.
export const themeScript = `(() => {
  const name = ${JSON.stringify(THEME_COOKIE)};
  const preference = document.cookie.split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1);
  const dark = preference === 'dark' ||
    (preference !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})()`

export function subscribeToTheme(onChange: () => void) {
  const media = window.matchMedia('(prefers-color-scheme: dark)')

  function synchronize() {
    applyInitialTheme(THEME_COOKIE)
    onChange()
  }

  const unsubscribe = subscribeToCookie(THEME_COOKIE, synchronize)
  window.addEventListener(THEME_CHANGE_EVENT, onChange)
  media.addEventListener('change', synchronize)

  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onChange)
    unsubscribe()
    media.removeEventListener('change', synchronize)
  }
}

export function isDarkTheme() {
  return document.documentElement.classList.contains('dark')
}

export function setDarkTheme(dark: boolean) {
  writeCookie(THEME_COOKIE, dark ? 'dark' : 'light', {
    maxAge: THEME_MAX_AGE,
  })
  document.documentElement.classList.toggle('dark', dark)
  if (readCookie(document.cookie, THEME_COOKIE) !== (dark ? 'dark' : 'light')) {
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT))
    console.error('Could not save theme preference.')
  }
}
