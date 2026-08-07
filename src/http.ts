// HTTP layer for the Seedance clients: retry-with-backoff + typed errors,
// using Node 18+ native `fetch` (no external deps).

export interface RetryOptions {
  retries?: number
  baseDelayMs?: number
  maxDelayMs?: number
  shouldRetry?: (err: unknown, attempt: number) => boolean
  onRetry?: (err: unknown, attempt: number, delayMs: number) => void
}

export class HttpError extends Error {
  status: number
  body: string
  constructor(status: number, body: string) {
    super(`HTTP ${status}: ${body.slice(0, 500)}`)
    this.status = status
    this.body = body
    this.name = 'HttpError'
  }
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])

export function defaultShouldRetry(err: unknown): boolean {
  if (err instanceof HttpError) return RETRYABLE_STATUS.has(err.status)
  // network/fetch errors bubble up as plain Error / TypeError — retry those.
  return true
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Retry with exponential backoff + full jitter. */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const retries = opts.retries ?? 3
  const base = opts.baseDelayMs ?? 500
  const max = opts.maxDelayMs ?? 8_000
  const shouldRetry = opts.shouldRetry ?? defaultShouldRetry
  let attempt = 0
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await fn()
    } catch (err) {
      attempt += 1
      if (attempt > retries || !shouldRetry(err, attempt)) throw err
      const exp = Math.min(max, base * 2 ** (attempt - 1))
      const delay = Math.floor(Math.random() * exp)
      opts.onRetry?.(err, attempt, delay)
      await sleep(delay)
    }
  }
}

export interface HttpClientConfig {
  apiKey: string
  baseUrl?: string
  retry?: RetryOptions
  /** Optional fetch override (e.g. a stub in tests). Defaults to global fetch. */
  fetch?: typeof fetch
}

/**
 * Minimal JSON HTTP client scoped to a single BytePlus ModelArk base URL and
 * bearer key. All request bodies are JSON; all successful responses are parsed
 * as JSON (empty body → {}). Non-2xx throws HttpError; retries apply per
 * `retry` config.
 */
export class HttpClient {
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly retry: RetryOptions
  private readonly _fetch: typeof fetch

  constructor(cfg: HttpClientConfig) {
    if (!cfg.apiKey) throw new Error('HttpClient: apiKey is required')
    this.apiKey = cfg.apiKey
    this.baseUrl = (cfg.baseUrl ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/+$/, '')
    this.retry = cfg.retry ?? {}
    this._fetch = cfg.fetch ?? globalThis.fetch
    if (typeof this._fetch !== 'function') {
      throw new Error(
        'HttpClient: global fetch is not available. Use Node 18+, or pass { fetch } explicitly.',
      )
    }
  }

  async request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`
    return withRetry<T>(async () => {
      const res = await this._fetch(url, {
        method: init.method ?? 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      })
      const text = await res.text()
      if (!res.ok) throw new HttpError(res.status, text)
      return (text ? JSON.parse(text) : {}) as T
    }, this.retry)
  }
}
