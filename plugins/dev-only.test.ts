import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, createServer } from 'vite'
import { expect, it } from 'vite-plus/test'
import { devOnlyPlugin } from './dev-only'

it('keeps marked modules in development and strips them from client and server builds', async () => {
  const root = await mkdtemp(join(tmpdir(), 'picsail-dev-only-'))
  try {
    await mkdir(join(root, 'src'))
    await writeFile(join(root, 'src', 'feature.dev.ts'), "export default 'development-only-secret'")
    await writeFile(join(root, 'dependency.dev.ts'), "export default 'dependency-still-present'")
    await writeFile(
      join(root, 'entry.ts'),
      "import feature from './src/feature.dev.ts'; import dependency from './dependency.dev.ts'; console.log(feature, dependency, import.meta.env.PICSAIL_DEV ? 'dev-branch' : 'safe-branch');",
    )

    const server = await createServer({
      configFile: false,
      root,
      logLevel: 'silent',
      server: { middlewareMode: true },
      plugins: [devOnlyPlugin()],
    })
    try {
      const feature: Record<string, unknown> = await server.ssrLoadModule('/src/feature.dev.ts')
      expect(feature.default).toBe('development-only-secret')
      expect(server.config.define?.['import.meta.env.PICSAIL_DEV']).toBe(true)
    } finally {
      await server.close()
    }

    for (const ssr of [false, true]) {
      const result = await build({
        configFile: false,
        root,
        logLevel: 'silent',
        plugins: [devOnlyPlugin()],
        define: { 'import.meta.env.DEV': true },
        build: {
          write: false,
          ssr,
          rolldownOptions: { input: join(root, 'entry.ts') },
        },
      })
      const outputs = Array.isArray(result) ? result : [result]
      const code = outputs.flatMap((result) => {
        if (!('output' in result)) throw new Error('Unexpected build watcher')
        return result.output.flatMap((item) => (item.type === 'chunk' ? [item.code] : []))
      })
      expect(code.join('\n')).not.toContain('development-only-secret')
      expect(code.join('\n')).not.toContain('dev-branch')
      expect(code.join('\n')).toContain('dependency-still-present')
      expect(code.join('\n')).toContain('safe-branch')
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
