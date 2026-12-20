import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }
import { devModulesPlugin } from './plugins/dev-modules.ts'
import { devOnlyPlugin } from './plugins/dev-only.ts'
import { ensureBucketPlugin } from './plugins/ensure-bucket.ts'
import { migrateDatabasePlugin } from './plugins/migrate-database.ts'
import { orpcRouterPlugin } from './plugins/orpc-router.ts'

const config = defineConfig({
  define: { 'import.meta.env.PICSAIL_VERSION': JSON.stringify(pkg.version) },
  server: {
    port: 3000,
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    devOnlyPlugin(),
    devModulesPlugin({ sourceDir: 'src', outputFile: 'src/dev-modules.gen.ts' }),
    migrateDatabasePlugin(),
    ensureBucketPlugin(),
    tailwindcss(),
    orpcRouterPlugin({ proceduresDir: 'src/server', outputFile: 'src/server/orpc/router.gen.ts' }),
    tanstackStart(),
    react({ compiler: true }),
  ],
})

export default config
