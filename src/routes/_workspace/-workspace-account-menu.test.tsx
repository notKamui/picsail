// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Sidebar, SidebarFooter, SidebarProvider } from '@/components/ui/sidebar'
import { useWorkspaceSignOut } from './-use-workspace-sign-out'
import { WorkspaceAccountMenu } from './-workspace-account-menu'
import { WorkspaceHeader } from './-workspace-header'

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  navigate: vi.fn(),
  invalidate: vi.fn(),
}))

await vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate: mocks.navigate, invalidate: mocks.invalidate }),
}))
await vi.mock('@/lib/auth-client', () => ({ authClient: { signOut: mocks.signOut } }))
await vi.mock('@/lib/session-query', () => ({
  currentUserQueryOptions: () => ({ queryKey: ['session'] }),
}))
await vi.mock('@/lib/orpc', () => ({
  orpc: {
    files: {
      list: { key: () => ['files', 'list'] },
      getMetadata: { key: () => ['files', 'metadata'] },
    },
    admin: { listFiles: { key: () => ['admin', 'files'] } },
  },
}))

function TestAccount({ mobile = false }: { mobile?: boolean }) {
  const account = useWorkspaceSignOut()
  const menu = (
    <WorkspaceAccountMenu
      user={{ name: 'Test User', email: 'user@example.test' }}
      account={account}
    />
  )
  return (
    <>
      {mobile ? (
        <Sidebar collapsible="icon">
          <SidebarFooter>{menu}</SidebarFooter>
        </Sidebar>
      ) : (
        menu
      )}
      <WorkspaceHeader active="files" signOutError={account.signOutError} />
    </>
  )
}

function renderMenu(open = true, mobile = false) {
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider open={open}>
        <TestAccount mobile={mobile} />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  return client
}

describe('workspace account menu', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => Object.assign(new EventTarget(), { matches: false })),
    )
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = vi.fn()
      },
    )
    document.documentElement.classList.remove('dark')
    // oxlint-disable-next-line unicorn/no-document-cookie
    document.cookie = 'picsail-theme=; Path=/; Max-Age=0'
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('opens from the collapsed sidebar and toggles the persisted theme', async () => {
    const user = userEvent.setup()
    renderMenu(false)
    const trigger = screen.getByRole('button', { name: 'Account menu' })
    await user.click(trigger)
    expect(screen.getByText('user@example.test')).toBeTruthy()
    const darkMode = screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })
    expect(darkMode.getAttribute('aria-checked')).toBe('false')

    await user.click(darkMode)
    expect(darkMode.getAttribute('aria-checked')).toBe('true')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.cookie).toContain('picsail-theme=dark')
  })

  it('signs out and clears private cached data', async () => {
    mocks.signOut.mockResolvedValue({ error: null })
    mocks.navigate.mockResolvedValue(undefined)
    mocks.invalidate.mockResolvedValue(undefined)
    const user = userEvent.setup()
    const client = renderMenu()
    client.setQueryData(['session'], { name: 'Test User' })
    client.setQueryData(['files', 'list'], ['private'])
    client.setQueryData(['files', 'metadata'], ['private'])
    client.setQueryData(['admin', 'files'], ['private'])

    await user.click(screen.getByRole('button', { name: 'Account menu' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledOnce())

    expect(client.getQueryData(['session'])).toBeNull()
    expect(client.getQueryData(['files', 'list'])).toBeUndefined()
    expect(client.getQueryData(['files', 'metadata'])).toBeUndefined()
    expect(client.getQueryData(['admin', 'files'])).toBeUndefined()
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/' })
  })

  it.each(['response', 'network'])(
    'shows an error and retries after a %s failure',
    async (kind) => {
      if (kind === 'network') {
        mocks.signOut.mockRejectedValueOnce(new Error('Unavailable'))
      } else {
        mocks.signOut.mockResolvedValueOnce({ error: { message: 'Unavailable' } })
      }
      mocks.signOut.mockResolvedValueOnce({ error: null })
      mocks.navigate.mockResolvedValue(undefined)
      mocks.invalidate.mockResolvedValue(undefined)
      const user = userEvent.setup()
      renderMenu()

      await user.click(screen.getByRole('button', { name: 'Account menu' }))
      await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain('Could not sign out')
      expect(
        screen.getByRole('menuitem', { name: 'Sign out' }).getAttribute('aria-disabled'),
      ).toBeNull()
      expect(mocks.navigate).not.toHaveBeenCalled()

      await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
      await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledOnce())
      expect(mocks.signOut).toHaveBeenCalledTimes(2)
    },
  )

  it('keeps sign-out errors visible when the menu closes during the request', async () => {
    let resolveRequest: ((result: { error: { message: string } }) => void) | undefined
    mocks.signOut.mockImplementation(
      () =>
        // oxlint-disable-next-line promise/avoid-new
        new Promise((resolve) => {
          resolveRequest = resolve
        }),
    )
    const user = userEvent.setup()
    renderMenu()

    await user.click(screen.getByRole('button', { name: 'Account menu' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(
      screen.getByRole('menuitem', { name: 'Signing out…' }).getAttribute('aria-disabled'),
    ).toBe('true')
    await user.keyboard('{Escape}')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Account menu' }))
    if (!resolveRequest) throw new Error('Sign-out request did not start')
    const resolve = resolveRequest
    await act(async () => resolve({ error: { message: 'Unavailable' } }))
    expect(screen.getByRole('alert').textContent).toContain('Could not sign out')
  })

  it('keeps the account menu usable inside the mobile sidebar', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) =>
        Object.assign(new EventTarget(), { matches: query.includes('max-width') }),
      ),
    )
    const user = userEvent.setup()
    renderMenu(true, true)

    await user.click(screen.getByRole('button', { name: 'Toggle Sidebar' }))
    await user.click(screen.getByRole('button', { name: 'Account menu' }))
    const darkMode = screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })
    await user.click(darkMode)
    expect(darkMode.getAttribute('aria-checked')).toBe('true')
    await user.keyboard('{Escape}')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Account menu' }))
  })
})
