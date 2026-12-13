import type { QueryClient } from '@tanstack/react-query'
import {
  HeadContent,
  ScriptOnce,
  Scripts,
  createRootRouteWithContext,
} from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getCookie, setResponseHeader } from '@tanstack/react-start/server'
import { DevTools } from '@/components/devtools'
import { SIDEBAR_PREFERENCE_COOKIE } from '@/components/ui/sidebar'
import { themeScript } from '@/lib/theme'
import appCss from '../styles.css?url'

/**
 * Reads the sidebar preference from the incoming request for consistent SSR and hydration.
 * @returns The preferred desktop sidebar state.
 */
const getInitialSidebarPreference = createServerFn({ method: 'GET' }).handler(() => {
  setResponseHeader('Cache-Control', 'private, no-store')
  const preference = getCookie(SIDEBAR_PREFERENCE_COOKIE)
  return preference === undefined || preference === 'true'
})

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient
}>()({
  beforeLoad: async () => ({ sidebarOpen: await getInitialSidebarPreference() }),
  head: () => ({
    meta: [
      {
        charSet: 'utf8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Picsail',
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
      {
        rel: 'icon',
        type: 'image/svg+xml',
        href: '/favicon.svg',
      },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <ScriptOnce>{themeScript}</ScriptOnce>
        <HeadContent />
      </head>
      <body>
        {children}
        <DevTools />
        <Scripts />
      </body>
    </html>
  )
}
