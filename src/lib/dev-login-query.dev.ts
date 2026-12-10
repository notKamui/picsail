import { orpc } from '@/lib/orpc'

/**
 * Builds the query listing local accounts for the development quick login.
 * Always refetched without retries so a stale or failing list is visible immediately.
 * @returns Typed oRPC query options for the local development accounts.
 */
export function devUsersQueryOptions() {
  return orpc.dev.users.queryOptions({
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

/**
 * Builds the mutation signing in as an existing local account.
 * @returns Typed oRPC mutation options for the development quick login.
 */
export function devLoginMutationOptions() {
  return orpc.dev.login.mutationOptions()
}
