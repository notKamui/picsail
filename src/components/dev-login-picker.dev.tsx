import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import * as z from 'zod'
import { Button } from '@/components/ui/button'

const devUsersSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    email: z.email(),
  }),
)

type DevLoginPickerProps = {
  onLogin: () => Promise<void>
}

export default function DevLoginPicker({ onLogin }: DevLoginPickerProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const users = useQuery({
    queryKey: ['dev-login', 'users'],
    queryFn: async () => {
      const response = await fetch('/api/__dev/login/users')
      if (!response.ok) throw new Error('Could not load local accounts.')
      return devUsersSchema.parse(await response.json())
    },
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const login = useMutation({
    mutationFn: async (userId: string) => {
      const response = await fetch('/api/__dev/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })
      if (!response.ok) throw new Error('Could not sign in as the selected account.')
      await onLogin()
    },
  })
  const selectedUserId =
    selectedId && users.data?.some((user) => user.id === selectedId)
      ? selectedId
      : (users.data?.[0]?.id ?? '')

  return (
    <div className="w-full space-y-3 border-t border-border pt-4">
      <p className="text-xs font-medium text-muted-foreground">Development only</p>
      {users.isError ? (
        <>
          <p role="alert" className="text-sm text-destructive">
            Could not load local accounts.
          </p>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full md:h-10"
            disabled={users.isFetching}
            onClick={() => void users.refetch()}
          >
            {users.isFetching ? 'Loading…' : 'Try again'}
          </Button>
        </>
      ) : (
        <>
          <label className="block text-sm font-medium" htmlFor="dev-login-user">
            Quick login as
          </label>
          <select
            id="dev-login-user"
            className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 md:h-10 md:text-sm"
            value={selectedUserId}
            disabled={!users.data?.length || login.isPending}
            onChange={(event) => setSelectedId(event.currentTarget.value)}
          >
            {users.isPending ? (
              <option value="">Loading local accounts…</option>
            ) : !users.data?.length ? (
              <option value="">No accounts available</option>
            ) : null}
            {users.data?.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name} ({user.email})
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full md:h-10"
            disabled={!selectedUserId || login.isPending}
            onClick={() => login.mutate(selectedUserId)}
          >
            {login.isPending ? 'Signing in…' : 'Quick sign in'}
          </Button>
          {login.isError ? (
            <p role="alert" className="text-sm text-destructive">
              Could not sign in as the selected account.
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}
