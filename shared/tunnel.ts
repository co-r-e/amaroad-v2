type Sharing = { id: string; title: string; key: string }
export type TunnelState =
  | { status: 'idle' }
  | { status: 'error'; error: string; reason?: keyof typeof tunnelErrors }
  | (Sharing & { status: 'connecting' | 'publishing' })
  | (Sharing & { status: 'active'; url: string })

// A single tunnel broadcasts to tabs that may use different languages.
export const tunnelErrors = {
  timeout: 'Cloudflare timed out. Check your network connection.',
  unreachable: 'The public link is unreachable. Try again later.',
  missing: 'Install cloudflared and try again.',
  launch: 'Could not start cloudflared.',
  lost: 'Lost the connection to Cloudflare.',
  connect: 'Could not connect to Cloudflare.',
}
