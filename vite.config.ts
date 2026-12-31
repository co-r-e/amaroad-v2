import { resolve } from 'node:path'
import type { PreviewServer, UserConfig, ViteDevServer } from 'vite'
import { API } from './server/api.ts'
import { browserUrl, client, defaultPort } from './server/config.ts'

export function config(api = new API()): UserConfig {
  const connect = async (server: ViteDevServer | PreviewServer) => {
    await api.start()
    server.middlewares.use(api.handle)
    server.httpServer?.once('listening', () => {
      const urls = server.resolvedUrls
      if (urls) urls.local = urls.local.map(browserUrl)
    })
    server.httpServer?.once('close', () => void api.close())
  }
  const local = { host: '127.0.0.1', port: defaultPort, strictPort: true, cors: false }
  return {
    ...client,
    server: {
      ...local,
      fs: { allow: [resolve('app'), resolve('shared'), resolve('node_modules')] },
      watch: { ignored: ['**/decks/**', '**/exports/**'] },
    },
    preview: local,
    build: {
      ...client.build,
      outDir: resolve('dist'),
      emptyOutDir: true,
    },
    plugins: [{ name: 'amaroad-local', configureServer: connect, configurePreviewServer: connect }],
  }
}
export default config()
