import { onError } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { createFileRoute } from '@tanstack/react-router'
import {
  createTmpFileUploadPlugin,
  logRequestError,
  normalizeFetchRequest,
} from '@/server/orpc/request'
import { router } from '@/server/orpc/router.gen'

const handler = new RPCHandler(router, {
  plugins: [createTmpFileUploadPlugin()],
  interceptors: [onError((error, { request }) => logRequestError(error, request.signal))],
})

export const Route = createFileRoute('/api/rpc/$')({
  server: {
    handlers: {
      ANY: async ({ request }) => {
        const { response } = await handler.handle(normalizeFetchRequest(request), {
          prefix: '/api/rpc',
        })

        return response ?? new Response('Not found', { status: 404 })
      },
    },
  },
})
