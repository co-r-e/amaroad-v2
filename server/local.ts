import { resolve } from 'node:path'
import { createServer } from 'vite'
import { config } from '../vite.config.ts'
import { API } from './api.ts'
import { Store } from './store.ts'
import type { quickTunnel } from './tunnel.ts'

export async function localServer(store = new Store(), connect?: typeof quickTunnel) {
  const api = new API(store, connect)
  const options = config(api)
  const server = await createServer({
    ...options,
    configFile: false,
    logLevel: 'error',
    server: { ...options.server, port: 0, hmr: false, open: false },
    cacheDir: resolve('node_modules/.vite-amaroad-cli'),
  })
  try {
    await server.listen()
  } catch (e) {
    await server.close()
    throw e
  }
  const address = server.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('Could not determine the port.')
  return {
    api,
    base: 'http://127.0.0.1:' + address.port,
    close: async () => {
      await api.close()
      await server.close()
    },
  }
}
