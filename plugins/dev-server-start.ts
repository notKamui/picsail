import type { InlineConfig, Plugin, ViteDevServer } from 'vite'
import type { DevModules } from '../src/dev-modules.gen'

type StartupEntry = { completed: boolean; servers: number }
type StartupState = Partial<Record<string, StartupEntry>>
type StartupConfig = InlineConfig & { picsailStartup?: StartupState }

export type DevStartupContext = {
  server: ViteDevServer
  logger: {
    info: (message: string, ...args: unknown[]) => void
    error: (message: string, ...args: unknown[]) => void
  }
  /** Loads a source module through the dev server; paths and types come from the generated `DevModules`. */
  loadModule: <P extends keyof DevModules>(path: P) => Promise<DevModules[P]>
}

export function createDevModuleLoader<Modules extends object = DevModules>(
  server: ViteDevServer,
): <P extends keyof Modules & string>(path: P) => Promise<Modules[P]> {
  return async (path) => (await server.ssrLoadModule(path)) as never
}

export function createDevStartupPlugin(
  name: string,
  initialize: (context: DevStartupContext) => Promise<void>,
): () => Plugin {
  return () => {
    let state: StartupState | undefined
    let entry: StartupEntry | undefined

    return {
      name: `picsail-${name}`,
      apply: (config, { command }) => command === 'serve' && config.mode !== 'test',
      async configureServer(server) {
        // Vite preserves its inline config across internal restarts, even when it reloads the config file.
        const config: StartupConfig = server.config.inlineConfig
        config.picsailStartup ??= {}
        state = config.picsailStartup
        state[name] ??= { completed: false, servers: 0 }
        entry = state[name]
        entry.servers++
        if (entry.completed) return

        const logger: DevStartupContext['logger'] = {
          info: (message, ...args) => console.info(`[${name}] ${message}`, ...args),
          error: (message, ...args) => console.error(`[${name}] ${message}`, ...args),
        }
        try {
          await initialize({
            server,
            logger,
            loadModule: createDevModuleLoader(server),
          })
        } catch (error) {
          logger.error('Startup failed:', error)
          throw error
        }
        entry.completed = true
      },
      closeServer() {
        if (!state || !entry) return
        entry.servers--
        if (entry.servers === 0) delete state[name]
      },
    }
  }
}
