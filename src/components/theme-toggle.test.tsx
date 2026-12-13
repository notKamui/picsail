// @vitest-environment jsdom
import { runInNewContext } from 'node:vm'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { writeCookie } from '@/lib/cookie'
import { applyInitialTheme, THEME_COOKIE, themeScript } from '@/lib/theme'
import { ThemeToggle } from './theme-toggle'

describe('theme preference', () => {
  let media: MediaQueryList

  beforeEach(() => {
    const target = new EventTarget()
    media = Object.assign(target, { matches: false }) as MediaQueryList
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => media),
    )
    document.documentElement.classList.remove('dark')
    // oxlint-disable-next-line unicorn/no-document-cookie
    document.cookie = `${THEME_COOKIE}=; Path=/; Max-Age=0`
    localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('initializes from the system or an explicit preference', () => {
    Object.defineProperty(media, 'matches', { value: true, configurable: true })
    applyInitialTheme(THEME_COOKIE)
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    // oxlint-disable-next-line unicorn/no-document-cookie
    document.cookie = `${THEME_COOKIE}=light; Path=/`
    applyInitialTheme(THEME_COOKIE)
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    // oxlint-disable-next-line unicorn/no-document-cookie
    document.cookie = `${THEME_COOKIE}=dark; Path=/`
    Object.defineProperty(media, 'matches', { value: false, configurable: true })
    applyInitialTheme(THEME_COOKIE)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('applies system and saved preferences in the pre-render script', () => {
    Object.defineProperty(media, 'matches', { value: true, configurable: true })
    runInNewContext(themeScript, { document, window })
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    // oxlint-disable-next-line unicorn/no-document-cookie
    document.cookie = `${THEME_COOKIE}=light; Path=/`
    runInNewContext(themeScript, { document, window })
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    // oxlint-disable-next-line unicorn/no-document-cookie
    document.cookie = `${THEME_COOKIE}=dark; Path=/`
    Object.defineProperty(media, 'matches', { value: false, configurable: true })
    runInNewContext(themeScript, { document, window })
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('toggles and persists the theme', async () => {
    const user = userEvent.setup()
    render(<ThemeToggle />)
    const button = screen.getByRole('button', { name: 'Toggle dark mode' })

    await user.click(button)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.cookie).toContain(`${THEME_COOKIE}=dark`)

    await user.click(button)
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(document.cookie).toContain(`${THEME_COOKIE}=light`)
  })

  it('responds to system changes until a preference is chosen and syncs other tabs', () => {
    render(<ThemeToggle />)
    Object.defineProperty(media, 'matches', { value: true, configurable: true })
    act(() => {
      media.dispatchEvent(new Event('change'))
    })
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    // oxlint-disable-next-line unicorn/no-document-cookie
    document.cookie = `${THEME_COOKIE}=light; Path=/`
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: `picsail:cookie-sync:${THEME_COOKIE}` }),
      )
    })
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    act(() => {
      media.dispatchEvent(new Event('change'))
    })
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('updates when the shared cookie writer changes the theme in this tab', () => {
    render(<ThemeToggle />)
    act(() => {
      writeCookie(THEME_COOKIE, 'dark', {})
    })
    expect(
      screen.getByRole('button', { name: 'Toggle dark mode' }).getAttribute('aria-pressed'),
    ).toBe('true')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('updates the current tab and reports when the preference cannot be saved', async () => {
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<ThemeToggle />)

    await user.click(screen.getByRole('button', { name: 'Toggle dark mode' }))
    expect(
      screen.getByRole('button', { name: 'Toggle dark mode' }).getAttribute('aria-pressed'),
    ).toBe('true')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(logError).toHaveBeenCalledWith('Could not save theme preference.')
  })
})
