// Task status vocabulary is shared between the 2.0 and 2.5 clients (the API
// uses the same states — only the request/response schemas differ).

export type SeedanceStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export const TERMINAL_STATUSES: readonly SeedanceStatus[] = [
  'succeeded',
  'failed',
  'cancelled',
]

export interface WaitOptions {
  intervalMs?: number
  timeoutMs?: number
  onTick?: (job: { taskId: string; status: SeedanceStatus }) => void
}

/** Shared config for both the 2.0 and 2.5 clients. */
export interface SeedanceClientConfig {
  /** BytePlus ModelArk API key (Bearer). Required. */
  apiKey: string
  /** Override the base URL. Defaults to the ap-southeast endpoint. */
  baseUrl?: string
  /**
   * Override the model id. If unset, each client uses its family's default
   * (`dreamina-seedance-2-0-260128` for 2.0, `dreamina-seedance-2-5-260628`
   * for 2.5).
   */
  modelId?: string
  /**
   * Field name for trusted portrait / asset-id references sent alongside the
   * refs list. Defaults to `character_ids` (the current ModelArk contract).
   */
  portraitAssetIdField?: string
  /** Retry/backoff config forwarded to the HTTP client. */
  retry?: import('./http.js').RetryOptions
  /** Optional fetch override, mainly for tests. */
  fetch?: typeof fetch
}
