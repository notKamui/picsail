import { SidebarTrigger } from '@/components/ui/sidebar'

export function WorkspaceHeader({
  active,
  signOutError,
}: {
  active: 'files' | 'upload' | 'admin'
  signOutError: string | null
}) {
  return (
    <>
      <header className="flex min-h-16 items-center gap-4 border-b border-border bg-background px-5 sm:px-8 lg:px-10">
        <div className="flex min-w-0 items-center gap-3 text-sm">
          <SidebarTrigger className="size-10" />
          <span className="hidden text-muted-foreground sm:inline">Workspace / </span>
          <span className="font-semibold">
            {active === 'admin' ? 'Administration' : active === 'upload' ? 'Upload' : 'My files'}
          </span>
        </div>
      </header>
      {signOutError && (
        <p role="alert" className="mx-5 mt-4 text-sm text-destructive sm:mx-8">
          {signOutError}
        </p>
      )}
    </>
  )
}
