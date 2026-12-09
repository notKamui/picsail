import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vite-plus/test'
import { orpc } from '@/lib/orpc'
import DevLoginPicker from './dev-login-picker.dev'

function renderPicker(client: QueryClient) {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <DevLoginPicker onLogin={async () => {}} />
    </QueryClientProvider>,
  )
}

vi.mock('@/lib/orpc', () => {
  return {
    orpc: {
      dev: {
        users: {
          queryKey: () => ['dev', 'users'],
          queryOptions: () => ({ queryKey: ['dev', 'users'], queryFn: () => [] }),
        },
        login: { mutationOptions: () => ({}) },
      },
    },
  }
})

describe('dev login picker', () => {
  it('shows loading and empty states until an account is available', () => {
    const client = new QueryClient()
    expect(renderPicker(client)).toContain('Loading local accounts…')

    client.setQueryData(orpc.dev.users.queryKey(), [])
    const html = renderPicker(client)
    expect(html).toContain('No accounts available')
    expect(html).toContain('disabled')
  })

  it('selects the first loaded account', () => {
    const client = new QueryClient()
    client.setQueryData(orpc.dev.users.queryKey(), [
      { id: 'first', name: 'First User', email: 'first@example.test' },
      { id: 'second', name: 'Second User', email: 'second@example.test' },
    ])
    const html = renderPicker(client)
    expect(html).toContain('First User (first@example.test)')
    expect(html).toContain('role="combobox"')
  })

  it('offers a retry when accounts cannot be loaded', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, retryOnMount: false } },
    })
    await expect(
      client.query({
        queryKey: orpc.dev.users.queryKey(),
        queryFn: async () => {
          throw new Error('Unavailable')
        },
      }),
    ).rejects.toThrow('Unavailable')

    const html = renderPicker(client)
    expect(html).toContain('Could not load local accounts.')
    expect(html).toContain('Try again')
    expect(html).not.toContain('for="dev-login-user"')
  })
})
