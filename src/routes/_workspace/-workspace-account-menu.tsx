import { Check, ChevronsUpDown, LogOut, Moon, UserRound } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { useDarkTheme } from '@/hooks/use-dark-theme'
import { setDarkTheme } from '@/lib/theme'
import type { useWorkspaceSignOut } from './-use-workspace-sign-out'

const menuItemClass =
  'relative flex min-h-10 cursor-default items-center gap-2 rounded-md px-2 text-sm outline-none select-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50'

export function WorkspaceAccountMenu({
  user,
  account,
}: {
  user: { name: string; email: string }
  account: ReturnType<typeof useWorkspaceSignOut>
}) {
  const { isMobile } = useSidebar()
  const dark = useDarkTheme()
  const { signOut, signOutError, signingOut } = account

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <SidebarMenuButton size="lg" tooltip="Account menu" aria-label="Account menu">
              <UserRound aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-left group-data-[collapsible=icon]:hidden">
                {user.name || user.email}
              </span>
              <ChevronsUpDown
                className="size-4 text-muted-foreground group-data-[collapsible=icon]:hidden"
                aria-hidden="true"
              />
            </SidebarMenuButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              side={isMobile ? 'top' : 'right'}
              align="end"
              sideOffset={8}
              className="z-50 w-64 max-w-(--radix-dropdown-menu-content-available-width) rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
            >
              <DropdownMenu.Label className="min-w-0 px-2 py-2">
                <span className="block truncate text-sm font-semibold">
                  {user.name || user.email}
                </span>
                {user.name && (
                  <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
                )}
              </DropdownMenu.Label>
              <DropdownMenu.Separator className="my-1 h-px bg-border" />
              <DropdownMenu.CheckboxItem
                checked={dark}
                onCheckedChange={setDarkTheme}
                onSelect={(event) => event.preventDefault()}
                className={menuItemClass}
              >
                <Moon className="size-4" aria-hidden="true" />
                <span className="flex-1">Dark mode</span>
                <DropdownMenu.ItemIndicator>
                  <Check className="size-4" aria-hidden="true" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.CheckboxItem>
              <DropdownMenu.Item
                disabled={signingOut}
                onSelect={(event) => {
                  event.preventDefault()
                  void signOut()
                }}
                className={menuItemClass}
              >
                <LogOut className="size-4" aria-hidden="true" />
                {signingOut ? 'Signing out…' : 'Sign out'}
              </DropdownMenu.Item>
              {signOutError && (
                <p role="alert" className="px-2 py-2 text-sm text-destructive">
                  {signOutError}
                </p>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
