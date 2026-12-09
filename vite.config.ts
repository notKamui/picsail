import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, lazyPlugins } from 'vite-plus'
import fmt from './oxfmt.config.ts'
import lint from './oxlint.config.ts'
import { buildServeEntrypoint } from './plugins/build-serve-entrypoint.ts'
import { devModulesPlugin } from './plugins/dev-modules.ts'
import { devOnlyPlugin } from './plugins/dev-only.ts'
import { ensureBucketPlugin } from './plugins/ensure-bucket.ts'
import { migrateDatabasePlugin } from './plugins/migrate-database.ts'
import { orpcRouterPlugin } from './plugins/orpc-router.ts'

const config = defineConfig({
  server: {
    port: 3000,
  },
  staged: {
    '*': 'vp check --fix',
  },
  fmt,
  lint,
  resolve: { tsconfigPaths: true },
  plugins: lazyPlugins(() => [
    devtools(),
    tailwindcss(),
    orpcRouterPlugin({ proceduresDir: 'src/server', outputFile: 'src/server/orpc/router.gen.ts' }),
    tanstackStart(),
    react({ compiler: true }),
    devOnlyPlugin(),
    devModulesPlugin({ sourceDir: 'src', outputFile: 'src/dev-modules.gen.ts' }),
    migrateDatabasePlugin(),
    ensureBucketPlugin(),
    buildServeEntrypoint(),
  ]),
  run: {
    cache: {
      scripts: true,
    },
    tasks: {
      up: {
        command: 'vpx taze major -lI --maturity-period 1 --request-timeout 10000',
        cache: false,
      },
      'dev:docker': {
        command: 'docker-compose -f docker-compose.dev.yml',
        cache: false,
      },
      'dev:docker:up': {
        command: 'docker-compose -f docker-compose.dev.yml up -d',
        cache: false,
      },
    },
  },
})

export default config
