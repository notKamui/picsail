import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import * as z from 'zod'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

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
  const selectedUser = users.data?.find((user) => user.id === selectedId) ?? users.data?.[0]
  const selectedUserId = selectedUser?.id ?? ''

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
          <Select
            value={selectedUserId}
            disabled={!users.data?.length || login.isPending}
            onValueChange={setSelectedId}
          >
            <SelectTrigger id="dev-login-user" className="h-11 w-full md:h-10">
              <SelectValue
                placeholder={users.isPending ? 'Loading local accounts…' : 'No accounts available'}
              >
                {selectedUser ? `${selectedUser.name} (${selectedUser.email})` : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {users.data?.map((user) => (
                <SelectItem key={user.id} value={user.id}>
                  {user.name} ({user.email})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
