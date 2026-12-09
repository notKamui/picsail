import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vite-plus/test'
import DevLoginPicker from './dev-login-picker.dev'

function renderPicker(client: QueryClient) {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <DevLoginPicker onLogin={async () => {}} />
    </QueryClientProvider>,
  )
}

describe('dev login picker', () => {
  it('shows loading and empty states until an account is available', () => {
    const client = new QueryClient()
    expect(renderPicker(client)).toContain('Loading local accounts…')

    client.setQueryData(['dev-login', 'users'], [])
    const html = renderPicker(client)
    expect(html).toContain('No accounts available')
    expect(html).toContain('disabled')
  })

  it('selects the first loaded account', () => {
    const client = new QueryClient()
    client.setQueryData(
      ['dev-login', 'users'],
      [
        { id: 'first', name: 'First User', email: 'first@example.test' },
        { id: 'second', name: 'Second User', email: 'second@example.test' },
      ],
    )
    const html = renderPicker(client)
    expect(html).toContain('<option value="first" selected="">First User (first@example.test)')
    expect(html).toContain('<option value="second">Second User (second@example.test)')
  })

  it('offers a retry when accounts cannot be loaded', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, retryOnMount: false } },
    })
    await expect(
      client.query({
        queryKey: ['dev-login', 'users'],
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
