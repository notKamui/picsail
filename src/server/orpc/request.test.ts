// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

await vi.mock('@/lib/env/server', () => ({ env: {} }))

import { logRequestError } from './request'

describe('logRequestError', () => {
  it('ignores abort errors only when the request was aborted', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const controller = new AbortController()
      const abort = new DOMException('Aborted', 'AbortError')
      controller.abort()
      logRequestError(abort, controller.signal)
      expect(log).not.toHaveBeenCalled()

      logRequestError(abort, new AbortController().signal)
      const failure = new Error('database unavailable')
      logRequestError(failure, controller.signal)
      expect(log).toHaveBeenCalledTimes(2)
      expect(log).toHaveBeenNthCalledWith(1, abort)
      expect(log).toHaveBeenNthCalledWith(2, failure)
    } finally {
      log.mockRestore()
    }
  })
})
