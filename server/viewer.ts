import { messages } from './i18n.ts'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join, extname } from 'node:path'
import { assetType, slideAssets, type DocumentData } from '../shared/schema.ts'
import { client } from './config.ts'
import { media } from './media.ts'

const types = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.woff2', 'font/woff2'],
  ['.svg', 'image/svg+xml'],
  ['.wasm', 'application/wasm'],
])

// Never proxy the dev server or serve files from a working directory. Only
// this build's output and a single frozen deck are reachable by the tunnel.
export async function viewer(data: DocumentData, assets: string) {
  const { build } = await import('vite')
  const bundle = await build({
    ...client,
    configFile: false,
    envFile: false,
    logLevel: 'error',
    define: { 'import.meta.env.AMAROAD_SHARED_ID': JSON.stringify(data.id) },
    build: { ...client.build, write: false },
  })
  if (!('output' in bundle)) throw new Error(messages().viewer)
  const files = new Map<string, { type: string; body: Buffer }>()
  for (const file of bundle.output) {
    const type = types.get(extname(file.fileName))
    if (!type) continue
    const body = Buffer.from(file.type === 'chunk' ? file.code : file.source)
    files.set(file.fileName === 'index.html' ? '/' : '/' + file.fileName, { type, body })
  }
  const path = '/api/decks/' + data.id
  files.set(path, { type: 'application/json; charset=utf-8', body: Buffer.from(JSON.stringify(data)) })
  const allowed = new Map<string, string>()
  for (const slide of data.deck.slides) {
    for (const name of slideAssets(slide)) allowed.set(path + '/assets/' + name, name)
  }
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('X-Amaroad-Viewer', '1')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    let url: string
    try {
      url = decodeURIComponent(req.url!.split('?', 1)[0])
    } catch {
      res.writeHead(400).end()
      return
    }
    const file = files.get(url)
    if (file) {
      res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.body.length })
      res.end(req.method === 'HEAD' ? undefined : file.body)
      return
    }
    const name = allowed.get(url)
    if (!name) {
      res.writeHead(404).end()
      return
    }
    void media(req, res, join(assets, name), assetType(name)!).catch(() => {
      if (res.headersSent) res.destroy()
      else res.writeHead(404).end()
    })
  })
}
