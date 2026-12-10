// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import DevLoginPicker from './dev-login-picker.dev'

const mocks = vi.hoisted(() => ({
  listUsers: vi.fn(),
  login: vi.fn(),
}))

vi.mock('@/lib/orpc', () => ({
  orpc: {
    dev: {
      users: {
        queryOptions: () => ({ queryKey: ['dev', 'users'], queryFn: mocks.listUsers }),
      },
      login: { mutationOptions: () => ({ mutationFn: mocks.login }) },
    },
  },
}))

const users = [
  { id: 'first', name: 'First User', email: 'first@example.test' },
  { id: 'second', name: 'Second User', email: 'second@example.test' },
]

function renderPicker(onLogin = vi.fn(async () => {})) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <DevLoginPicker onLogin={onLogin} />
    </QueryClientProvider>,
  )
  return onLogin
}

describe('dev login picker', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    Element.prototype.scrollIntoView = vi.fn()
    mocks.listUsers.mockResolvedValue(users)
    mocks.login.mockResolvedValue({ ok: true })
  })

  afterEach(() => {
    cleanup()
  })

  it('disables sign-in when no accounts are available', async () => {
    mocks.listUsers.mockResolvedValue([])
    renderPicker()

    expect(await screen.findByText('No accounts available')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Quick login as' }).hasAttribute('disabled')).toBe(
      true,
    )
    expect(screen.getByRole('button', { name: 'Quick sign in' }).hasAttribute('disabled')).toBe(
      true,
    )
  })

  it('signs in as the selected account and completes login', async () => {
    const user = userEvent.setup()
    const onLogin = renderPicker()

    const select = await screen.findByRole('combobox', { name: 'Quick login as' })
    await waitFor(() => expect(select.textContent).toContain('First User'))
    await user.tab()
    await user.keyboard('{Enter}')
    await screen.findByRole('option', { name: 'Second User (second@example.test)' })
    await user.keyboard('{ArrowDown}{Enter}')
    await user.click(screen.getByRole('button', { name: 'Quick sign in' }))

    await waitFor(() => expect(onLogin).toHaveBeenCalledOnce())
    expect(mocks.login).toHaveBeenCalledExactlyOnceWith({ userId: 'second' }, expect.anything())
  })

  it('does not complete login when sign-in fails', async () => {
    mocks.login.mockRejectedValue(new Error('Unavailable'))
    const user = userEvent.setup()
    const onLogin = renderPicker()

    await screen.findByText('First User (first@example.test)')
    await user.click(screen.getByRole('button', { name: 'Quick sign in' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Could not sign in as the selected account.')
    expect(onLogin).not.toHaveBeenCalled()
  })

  it('retries loading accounts after a failure', async () => {
    mocks.listUsers.mockRejectedValueOnce(new Error('Unavailable'))
    const user = userEvent.setup()
    renderPicker()

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Could not load local accounts.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('First User (first@example.test)')).toBeTruthy()
    expect(mocks.listUsers).toHaveBeenCalledTimes(2)
  })
})
