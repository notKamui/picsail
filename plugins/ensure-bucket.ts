import { createDevStartupPlugin } from './dev-server-start.ts'

/**
 * Creates a development-only Vite plugin that initializes the S3 bucket when the
 * dev server starts, but not during tests. Startup waits for initialization;
 * failures are logged and prevent the server from starting.
 * @returns The Vite plugin; no storage requests occur until server configuration.
 */
export const ensureBucketPlugin = createDevStartupPlugin(
  'ensure-bucket',
  async ({ logger, loadModule }) => {
    logger.info('Initializing S3 bucket...')
    const { ensureBucket } = await loadModule('/src/server/storage/index.ts')
    await ensureBucket()
    logger.info('S3 bucket is ready.')
  },
)
