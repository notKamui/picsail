import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'

export function devOnlyPlugin(): Plugin {
  let sourceDir: string
  let building: boolean
  return {
    name: 'picsail:dev-only',
    enforce: 'pre',
    config(_config, { command, mode }) {
      return {
        define: {
          'import.meta.env.PICSAIL_DEV': command === 'serve' && mode === 'development',
        },
      }
    },
    configResolved(config) {
      sourceDir = resolve(config.root, 'src')
      building = config.command === 'build'
    },
    load(id) {
      if (!building) return
      const file = id.split('?', 1)[0]
      const sourcePath = relative(sourceDir, file)
      if (
        !isAbsolute(sourcePath) &&
        sourcePath !== '..' &&
        !sourcePath.startsWith(`..${sep}`) &&
        /\.dev(?:\.rpc)?\.tsx?$/.test(file)
      ) {
        return 'export default undefined'
      }
    },
  }
}
