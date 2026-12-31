import { t, language } from './i18n.ts'
export async function request(path: string, data?: unknown, method = 'POST', signal?: AbortSignal) {
  const headers = { 'Accept-Language': language }
  const response = await fetch(
    '/api/' + path,
    data === undefined
      ? { cache: 'no-store', headers }
      : {
          method,
          signal,
          headers: { ...headers, 'Content-Type': 'application/json', 'X-Amaroad': '1' },
          body: JSON.stringify(data),
        },
  )
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    throw new Error(payload.error || t.requestFailed + ' (' + response.status + ')')
  }
  return response
}
export async function api<T>(
  path: string,
  data?: unknown,
  method = 'POST',
  signal?: AbortSignal,
): Promise<T> {
  return (await request(path, data, method, signal)).json()
}
