import { HttpClient, HttpError } from './http.js'
import type { SeedanceClientConfig, SeedanceStatus, WaitOptions } from './types.js'
import { TERMINAL_STATUSES } from './types.js'
import {
  AUTO_DURATION_20,
  SEEDANCE_20_MODEL_ID,
  kindForRole20,
  validate20,
  type RefKind20,
  type RefRole20,
  type SeedanceRatio20,
  type SeedanceRef20,
  type SeedanceResolution20,
  type SeedanceTaskInput20,
} from './validator-2-0.js'

// Seedance 2.0 series client (flagship / fast / mini share the same request
// surface; pick per-request by setting `model` on createTask or overriding
// `modelId` when constructing the client).

type PartType = 'text' | 'image_url' | 'video_url' | 'audio_url'
interface ContentPart {
  type: PartType
  text?: string
  role?: RefRole20
  image_url?: { url: string }
  video_url?: { url: string }
  audio_url?: { url: string }
}

const TOKEN_LABEL: Record<RefKind20, string> = { image: 'Image', video: 'Video', audio: 'Audio' }

export function buildContent20(
  prompt: string,
  refs: SeedanceRef20[] = [],
): { content: ContentPart[]; indexMap: Record<string, string> } {
  const content: ContentPart[] = []
  if (prompt) content.push({ type: 'text', text: prompt })
  const indexMap: Record<string, string> = {}
  const counters: Record<RefKind20, number> = { image: 0, video: 0, audio: 0 }
  for (const ref of refs) {
    const kind: RefKind20 = ref.kind ?? kindForRole20(ref.role)
    const type = `${kind}_url` as PartType
    content.push({ type, role: ref.role, [type]: { url: ref.url } } as ContentPart)
    const n = (counters[kind] += 1)
    indexMap[`@${TOKEN_LABEL[kind]}${n}`] = ref.url
  }
  return { content, indexMap }
}

export interface SeedanceJob20 {
  taskId: string
  status: SeedanceStatus
  videoUrl?: string
  lastFrameUrl?: string
  error?: string
  errorCode?: string
  indexMap?: Record<string, string>
  raw?: unknown
}

interface CreateTaskResponse {
  id: string
}

function extractVideoUrl(task: unknown): string | undefined {
  const t = task as Record<string, any>
  return (
    t?.content?.video_url ||
    t?.video_url ||
    t?.result?.video_url ||
    t?.data?.video_url ||
    (Array.isArray(t?.content) ? t.content.find((c: any) => c?.video_url)?.video_url : undefined)
  )
}
function extractLastFrame(task: unknown): string | undefined {
  const t = task as Record<string, any>
  return t?.content?.last_frame_url || t?.last_frame_url || t?.result?.last_frame_url
}
function extractError(task: unknown): { message?: string; code?: string } {
  const t = task as Record<string, any>
  if (!t?.error) return {}
  if (typeof t.error === 'string') return { message: t.error }
  return { message: t.error?.message, code: t.error?.code }
}

export class Seedance20 {
  private readonly http: HttpClient
  private readonly modelId: string
  private readonly portraitAssetIdField: string

  constructor(cfg: SeedanceClientConfig) {
    this.http = new HttpClient({
      apiKey: cfg.apiKey,
      baseUrl: cfg.baseUrl,
      retry: cfg.retry,
      fetch: cfg.fetch,
    })
    this.modelId = cfg.modelId ?? SEEDANCE_20_MODEL_ID
    this.portraitAssetIdField = cfg.portraitAssetIdField ?? 'character_ids'
  }

  async createTask(input: SeedanceTaskInput20): Promise<SeedanceJob20> {
    validate20(input)
    const { content, indexMap } = buildContent20(input.prompt ?? '', input.refs)

    const body: Record<string, unknown> = {
      model: input.model || this.modelId,
      content,
    }
    const opt = <K extends keyof SeedanceTaskInput20>(k: K, apiName: string): void => {
      if (input[k] !== undefined) (body as any)[apiName] = input[k]
    }
    opt('ratio', 'ratio')
    opt('duration', 'duration')
    opt('resolution', 'resolution')
    opt('generateAudio', 'generate_audio')
    opt('watermark', 'watermark')
    opt('cameraFixed', 'camera_fixed')
    opt('seed', 'seed')
    opt('returnLastFrame', 'return_last_frame')
    opt('callbackUrl', 'callback_url')
    opt('serviceTier', 'service_tier')
    opt('priority', 'priority')
    opt('safetyIdentifier', 'safety_identifier')
    opt('executionExpiresAfter', 'execution_expires_after')

    if (input.assetIds?.length) {
      const field = input.assetIdField ?? this.portraitAssetIdField
      body[field] = input.assetIds
    }

    try {
      const data = await this.http.request<CreateTaskResponse>('/contents/generations/tasks', {
        method: 'POST',
        body,
      })
      return { taskId: data.id, status: 'queued', indexMap }
    } catch (err) {
      if (err instanceof HttpError) {
        let code: string | undefined
        try {
          const parsed = JSON.parse(err.body)
          code = parsed?.error?.code ?? parsed?.code
        } catch {
          /* body isn't JSON */
        }
        throw Object.assign(err, { errorCode: code })
      }
      throw err
    }
  }

  async getTask(taskId: string): Promise<SeedanceJob20> {
    const data = await this.http.request<{ id: string; status: SeedanceStatus }>(
      `/contents/generations/tasks/${taskId}`,
      { method: 'GET' },
    )
    const { message, code } = extractError(data)
    return {
      taskId,
      status: data.status,
      videoUrl: extractVideoUrl(data),
      lastFrameUrl: extractLastFrame(data),
      error: message,
      errorCode: code,
      raw: data,
    }
  }

  async cancelTask(taskId: string): Promise<void> {
    await this.http.request<unknown>(`/contents/generations/tasks/${taskId}`, { method: 'DELETE' })
  }

  async waitForTask(taskId: string, opts: WaitOptions = {}): Promise<SeedanceJob20> {
    const interval = opts.intervalMs ?? 30_000
    const timeout = opts.timeoutMs ?? 30 * 60_000
    const start = Date.now()
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const job = await this.getTask(taskId)
      opts.onTick?.(job)
      if (TERMINAL_STATUSES.includes(job.status)) return job
      if (Date.now() - start > timeout) {
        return { taskId, status: 'failed', error: 'poll timeout', errorCode: 'ClientTimeout' }
      }
      await new Promise((r) => setTimeout(r, interval))
    }
  }

  async generate(input: SeedanceTaskInput20, opts?: WaitOptions): Promise<SeedanceJob20> {
    const created = await this.createTask(input)
    const done = await this.waitForTask(created.taskId, opts)
    return { ...done, indexMap: created.indexMap }
  }

  // ─── Preset helpers ────────────────────────────────────────────────────

  textToVideo(args: {
    prompt: string
    ratio?: SeedanceRatio20
    duration?: number
    resolution?: SeedanceResolution20
    generateAudio?: boolean
  }) {
    return this.createTask({
      prompt: args.prompt,
      ratio: args.ratio ?? '16:9',
      duration: args.duration ?? AUTO_DURATION_20,
      resolution: args.resolution,
      generateAudio: args.generateAudio,
    })
  }

  firstFrame(args: {
    prompt: string
    firstFrame: string
    lastFrame?: string
    duration?: number
    ratio?: SeedanceRatio20
    generateAudio?: boolean
  }) {
    const refs: SeedanceRef20[] = [{ url: args.firstFrame, role: 'first_frame' }]
    if (args.lastFrame) refs.push({ url: args.lastFrame, role: 'last_frame' })
    return this.createTask({
      prompt: args.prompt,
      refs,
      ratio: args.ratio ?? '16:9',
      duration: args.duration ?? AUTO_DURATION_20,
      generateAudio: args.generateAudio,
    })
  }

  multimodalRef(args: {
    prompt: string
    refs: SeedanceRef20[]
    ratio?: SeedanceRatio20
    duration?: number
    resolution?: SeedanceResolution20
    generateAudio?: boolean
  }) {
    return this.createTask({
      prompt: args.prompt,
      refs: args.refs,
      ratio: args.ratio ?? '16:9',
      duration: args.duration ?? AUTO_DURATION_20,
      resolution: args.resolution,
      generateAudio: args.generateAudio,
    })
  }
}
