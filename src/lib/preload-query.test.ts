import { setTimeout as delay } from 'node:timers/promises'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vite-plus/test'
import { preloadQuery } from './preload-query'

describe('preloadQuery', () => {
  it('does not report a shared query cancelled when its observer unmounts', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const client = new QueryClient()
      const options = {
        queryKey: ['files'],
        queryFn: ({ signal }: { signal: AbortSignal }) => delay(60_000, undefined, { signal }),
      }
      const preload = preloadQuery(client.query(options), 'Preload failed:')
      const unsubscribe = new QueryObserver(client, options).subscribe(() => {})
      unsubscribe()
      await preload
      expect(log).not.toHaveBeenCalled()
    } finally {
      log.mockRestore()
    }
  })

  it('reports real preload failures', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const error = new Error('unavailable')
      await preloadQuery(Promise.reject(error), 'Preload failed:')
      expect(log).toHaveBeenCalledWith('Preload failed:', error)
    } finally {
      log.mockRestore()
    }
  })
})
