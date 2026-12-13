// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vite-plus/test'
import { readCookie, serializeCookie, subscribeToCookie, writeCookie } from '@/lib/cookie'
import { useCookie } from './use-cookie'

function TestCookie({ initial }: { initial: boolean | undefined }) {
  const [value] = useCookie('preference', initial, {
    serialize: String,
    deserialize: (raw) => raw === 'true',
  })
  return createElement('span', null, value === undefined ? 'missing' : String(value))
}

function CookieControl() {
  const [value, setValue] = useCookie('preference', undefined, {
    serialize: String,
    deserialize: String,
  })
  return createElement('button', { onClick: () => setValue('dark') }, value ?? 'missing')
}

describe('cookie helpers', () => {
  it('reads exact names and decodes values', () => {
    expect(readCookie('other=one; my%20cookie=hello%3B%20world; last=two', 'my cookie')).toBe(
      'hello; world',
    )
    expect(readCookie('sidebar_extra=false; sidebar=', 'sidebar')).toBe('')
    expect(readCookie('sidebar_extra=false', 'sidebar')).toBeUndefined()
  })

  describe('useCookie', () => {
    it('uses the typed server value and strict boolean deserialization during SSR', () => {
      expect(renderToString(createElement(TestCookie, { initial: false }))).toBe(
        '<span>false</span>',
      )
    })

    it('preserves an absent server value', () => {
      expect(renderToString(createElement(TestCookie, { initial: undefined }))).toBe(
        '<span>missing</span>',
      )
    })
  })

  it('encodes values and supports cookie attributes', () => {
    expect(serializeCookie('my cookie', 'hello; world', {})).toBe(
      'my%20cookie=hello%3B%20world; Path=/; SameSite=Lax',
    )
    expect(
      serializeCookie('preference', 'false', {
        path: '/app',
        maxAge: 60,
        sameSite: 'Strict',
        secure: true,
      }),
    ).toBe('preference=false; Path=/app; Max-Age=60; SameSite=Strict; Secure')
  })

  it('notifies only subscribers to the changed cookie in this tab and other tabs', () => {
    const preferenceChanged = vi.fn()
    const otherChanged = vi.fn()
    const unsubscribe = subscribeToCookie('preference', preferenceChanged)
    const unsubscribeOther = subscribeToCookie('other', otherChanged)

    try {
      writeCookie('preference', 'dark', {})
      expect(readCookie(document.cookie, 'preference')).toBe('dark')
      expect(preferenceChanged).toHaveBeenCalledTimes(1)
      expect(otherChanged).not.toHaveBeenCalled()

      window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }))
      window.dispatchEvent(new StorageEvent('storage', { key: 'picsail:cookie-sync:other' }))
      expect(preferenceChanged).toHaveBeenCalledTimes(1)
      expect(otherChanged).toHaveBeenCalledTimes(1)

      window.dispatchEvent(new StorageEvent('storage', { key: 'picsail:cookie-sync:preference' }))
      expect(preferenceChanged).toHaveBeenCalledTimes(2)
    } finally {
      unsubscribe()
      unsubscribeOther()
      // oxlint-disable-next-line unicorn/no-document-cookie
      document.cookie = 'preference=; Path=/; Max-Age=0'
      localStorage.removeItem('picsail:cookie-sync:preference')
    }

    window.dispatchEvent(new StorageEvent('storage', { key: 'picsail:cookie-sync:preference' }))
    expect(preferenceChanged).toHaveBeenCalledTimes(2)
  })

  it('updates hook consumers after local and cross-tab changes', async () => {
    const user = userEvent.setup()
    try {
      render(createElement(CookieControl))
      await user.click(screen.getByRole('button', { name: 'missing' }))
      expect(screen.getByRole('button', { name: 'dark' })).toBeTruthy()

      // oxlint-disable-next-line unicorn/no-document-cookie
      document.cookie = 'preference=light; Path=/'
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: 'picsail:cookie-sync:preference' }))
      })
      expect(screen.getByRole('button', { name: 'light' })).toBeTruthy()
    } finally {
      cleanup()
      // oxlint-disable-next-line unicorn/no-document-cookie
      document.cookie = 'preference=; Path=/; Max-Age=0'
      localStorage.removeItem('picsail:cookie-sync:preference')
    }
  })
})
