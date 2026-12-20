// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveConfig } from 'vite'
import { expect, it } from 'vitest'
import { devModulesPlugin } from './dev-modules'

it('generates a type map of source modules, skipping tests and generated files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'picsail-dev-modules-'))
  try {
    await mkdir(join(root, 'src', 'lib'), { recursive: true })
    for (const file of [
      'src/lib/env.ts',
      'src/lib/view.tsx',
      'src/lib/env.test.ts',
      'src/routeTree.gen.ts',
      'src/types.d.ts',
    ]) {
      await writeFile(join(root, file), 'export {}')
    }

    await resolveConfig(
      {
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [devModulesPlugin({ sourceDir: 'src', outputFile: 'plugins/dev-modules.gen.ts' })],
      },
      'serve',
    )

    const output = await readFile(join(root, 'plugins', 'dev-modules.gen.ts'), 'utf8')
    expect(output).toContain("'/src/lib/env.ts': typeof import('../src/lib/env')")
    expect(output).toContain("'/src/lib/view.tsx': typeof import('../src/lib/view')")
    expect(output).not.toMatch(/test|routeTree|types/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
