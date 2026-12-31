import { resolve } from 'node:path'

export const defaultPort = 3851

// Keep internal requests on IPv4 even when localhost resolves to ::1 first.
export function browserUrl(address: string) {
  const url = new URL(address)
  if (url.hostname === '127.0.0.1') url.hostname = 'localhost'
  return url.href
}

export const client = {
  root: resolve('app'),
  publicDir: false,
  build: {
    target: 'es2022',
    // Three's WebGPU backend is an optional, lazy-loaded chunk.
    chunkSizeWarningLimit: 1350,
  },
} as const
