import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import pkg from '../../../package.json' with { type: 'json' }
import { WorkspaceSidebar } from './-workspace-sidebar'

await vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))

await vi.mock('./-workspace-account-menu', () => ({
  WorkspaceAccountMenu: () => null,
}))

describe('WorkspaceSidebar', () => {
  it('renders the injected package version', () => {
    const html = renderToStaticMarkup(
      <SidebarProvider>
        <WorkspaceSidebar
          active="files"
          isAdmin={false}
          user={{ name: 'User', email: 'u@x.test' }}
          account={{ signOut: async () => {}, signOutError: null, signingOut: false }}
        />
      </SidebarProvider>,
    )
    expect(html).toContain(`>v${pkg.version}</p>`)
  })
})
