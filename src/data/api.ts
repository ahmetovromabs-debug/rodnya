import type { Session } from './model'
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export async function api<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const binary = body instanceof Blob
  const headers: Record<string, string> = { 'x-rodnya': '1' }
  if (body !== undefined) headers['Content-Type'] = binary ? 'application/octet-stream' : 'application/json'
  const response = await fetch('/api' + url, {
    method,
    headers,
    cache: 'no-store',
    body: binary ? body : JSON.stringify(body),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new ApiError(response.status, data.error || 'Сайт временно недоступен. Попробуй ещё раз.')
  }
  return response.status === 204 ? (undefined as T) : response.json()
}
export function boot() {
  const q = new URLSearchParams(location.hash.slice(1))
  const invite = q.get('invite') || undefined
  const id =
    new URLSearchParams(location.search).get('tree') ||
    sessionStorage.getItem('rodnya.tree') ||
    localStorage.getItem('rodnya.tree') ||
    undefined
  return api<Session>('/start', 'POST', { invite, id })
}
export const message = (e: unknown) =>
  e instanceof TypeError && /fetch|load failed/i.test(e.message)
    ? 'Связь с сервером прервалась. Проверь подключение.'
    : e instanceof Error
      ? e.message
      : 'Попробуй ещё раз.'
