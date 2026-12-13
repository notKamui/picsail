import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { orpc } from '@/lib/orpc'
import { currentUserQueryOptions } from '@/lib/session-query'
import { tryAsync } from '@/lib/try'

export function useWorkspaceSignOut() {
  const queryClient = useQueryClient()
  const router = useRouter()
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  async function signOut() {
    setSigningOut(true)
    setSignOutError(null)
    const [requestError, result] = await tryAsync(authClient.signOut())
    setSigningOut(false)
    if (requestError || result.error) {
      setSignOutError('Could not sign out. Please try again.')
      return
    }
    queryClient.setQueryData(currentUserQueryOptions().queryKey, null)
    await queryClient.cancelQueries({ queryKey: orpc.files.list.key() })
    queryClient.removeQueries({ queryKey: orpc.files.list.key() })
    queryClient.removeQueries({ queryKey: orpc.files.getMetadata.key() })
    await queryClient.cancelQueries({ queryKey: orpc.admin.listFiles.key() })
    queryClient.removeQueries({ queryKey: orpc.admin.listFiles.key() })
    await router.navigate({ to: '/' })
    await router.invalidate()
  }

  return { signOut, signOutError, signingOut }
}
