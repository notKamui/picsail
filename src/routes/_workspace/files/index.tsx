import { createFileRoute } from '@tanstack/react-router'
import { UploadWorkspace } from '@/components/upload-workspace'
import { personalFilesQueryOptions } from '@/lib/file-list-query'
import { preloadQuery } from '@/lib/preload-query'

export const Route = createFileRoute('/_workspace/files/')({
  head: () => ({ meta: [{ title: 'My files · Picsail' }] }),
  loader: async ({ context }) => {
    await preloadQuery(
      context.queryClient.query(personalFilesQueryOptions(context.user.id, 1)),
      'Could not preload personal files:',
    )
  },
  component: Home,
})

function Home() {
  const { user } = Route.useRouteContext()
  return <UploadWorkspace key={user.id} userId={user.id} />
}
