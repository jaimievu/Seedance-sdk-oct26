import { HttpClient, HttpError } from './http.js'
import type { SeedanceClientConfig, SeedanceStatus, WaitOptions } from './types.js'
import { TERMINAL_STATUSES } from './types.js'
import {
  AUTO_DURATION_25,
  SEEDANCE_25_MODEL_ID,
  kindForRole,
  validate25,
  type RefKind25,
  type RefRole25,
  type SeedanceOutputFormat25,
  type SeedanceRatio25,
  type SeedanceRef25,
  type SeedanceResolution25,
  type SeedanceTaskInput25,
  type TaskType25,
} from './validator-2-5.js'

// Seedance 2.5 client. Talks to POST /contents/generations/tasks and
// GET /contents/generations/tasks/{id} on ModelArk, but:
//   - enforces the 2.5 task-type constraints BEFORE submission so callers get a
//     synchronous SeedanceValidationError instead of the async
//     `InvalidParameter.TaskTypeConstraint` returned after task classification
//   - carries the positional prompt-token indexMap (@Image1 / @Video1 / @Audio1)
//     back so callers can confirm alignment with their prompt
//   - keeps retry semantics (429/5xx with backoff) via HttpClient

type PartType = 'text' | 'image_url' | 'video_url' | 'audio_url'
interface ContentPart {
  type: PartType
  text?: string
  role?: RefRole25
  image_url?: { url: string }
  video_url?: { url: string }
  audio_url?: { url: string }
}

// The 2.5 tutorial uses "@Image1", "@Video1", "@Audio1" (no space, @-prefixed).
const TOKEN_LABEL: Record<RefKind25, string> = { image: 'Image', video: 'Video', audio: 'Audio' }

export function buildContent25(
  prompt: string,
  refs: SeedanceRef25[] = [],
): { content: ContentPart[]; indexMap: Record<string, string> } {
  const content: ContentPart[] = []
  if (prompt) content.push({ type: 'text', text: prompt })
  const indexMap: Record<string, string> = {}
  const counters: Record<RefKind25, number> = { image: 0, video: 0, audio: 0 }
  for (const ref of refs) {
    const kind: RefKind25 = ref.kind ?? kindForRole(ref.role)
    const type = `${kind}_url` as PartType
    content.push({ type, role: ref.role, [type]: { url: ref.url } } as ContentPart)
    const n = (counters[kind] += 1)
    indexMap[`@${TOKEN_LABEL[kind]}${n}`] = ref.url
  }
  return { content, indexMap }
}

export interface SeedanceJob25 {
  taskId: string
  status: SeedanceStatus
  taskType?: TaskType25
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

export class Seedance25 {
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
    this.modelId = cfg.modelId ?? SEEDANCE_25_MODEL_ID
    this.portraitAssetIdField = cfg.portraitAssetIdField ?? 'character_ids'
  }

  /**
   * POST a Seedance 2.5 video generation task. Validates the request against
   * the 2.5 task-type constraints first, then assembles the API body.
   */
  async createTask(input: SeedanceTaskInput25): Promise<SeedanceJob25> {
    const { taskType } = validate25(input)

    // Draft mode step 2: content is just the draft_task reference; the model
    // reuses the draft's prompt/assets/seed/audio/ratio/duration.
    const finalFromDraft = !!input.draftTaskId
    const { content, indexMap } = finalFromDraft
      ? { content: [{ type: 'draft_task', draft_task: { id: input.draftTaskId } }], indexMap: {} as Record<string, string> }
      : buildContent25(input.prompt ?? '', input.refs)

    const body: Record<string, unknown> = {
      model: input.model || this.modelId,
      content,
    }
    const opt = <K extends keyof SeedanceTaskInput25>(k: K, apiName: string): void => {
      if (input[k] !== undefined) (body as any)[apiName] = input[k]
    }
    if (finalFromDraft) {
      // Only resolution (1080p) and output knobs are allowed in step 2.
      body.resolution = input.resolution ?? '1080p'
      opt('outputFormat', 'output_format')
      opt('watermark', 'watermark')
      opt('callbackUrl', 'callback_url')
      opt('returnLastFrame', 'return_last_frame')
    } else {
    opt('ratio', 'ratio')
    opt('duration', 'duration')
    opt('resolution', 'resolution')
    opt('outputFormat', 'output_format')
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
    opt('draft', 'draft')
    }

    if (input.assetIds?.length) {
      const field = input.assetIdField ?? this.portraitAssetIdField
      body[field] = input.assetIds
    }

    try {
      const data = await this.http.request<CreateTaskResponse>('/contents/generations/tasks', {
        method: 'POST',
        body,
      })
      return { taskId: data.id, status: 'queued', taskType, indexMap }
    } catch (err) {
      // Surface the ModelArk error code (e.g. InvalidParameter.TaskTypeConstraint)
      // in a shape that mirrors the async-error case.
      if (err instanceof HttpError) {
        let code: string | undefined
        try {
          const parsed = JSON.parse(err.body)
          code = parsed?.error?.code ?? parsed?.code
        } catch {
          /* body isn't JSON */
        }
        throw Object.assign(err, { errorCode: code, taskType })
      }
      throw err
    }
  }

  async getTask(taskId: string): Promise<SeedanceJob25> {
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

  /** Poll to a terminal state. Defaults: 30s tick, 30-min ceiling. */
  async waitForTask(taskId: string, opts: WaitOptions = {}): Promise<SeedanceJob25> {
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

  /** One-shot: submit → poll → return the finished task. */
  async generate(input: SeedanceTaskInput25, opts?: WaitOptions): Promise<SeedanceJob25> {
    const created = await this.createTask(input)
    const done = await this.waitForTask(created.taskId, opts)
    return { ...done, taskType: created.taskType, indexMap: created.indexMap }
  }

  // ─── Preset helpers that pin task-type constraints for you ─────────────

  editVideo(args: {
    prompt: string
    video: string
    extraRefs?: SeedanceRef25[]
    outputFormat?: SeedanceOutputFormat25
    generateAudio?: boolean
  }) {
    return this.createTask({
      prompt: args.prompt,
      refs: [{ url: args.video, role: 'reference_video' }, ...(args.extraRefs ?? [])],
      ratio: 'adaptive',
      duration: AUTO_DURATION_25,
      outputFormat: args.outputFormat ?? 'mov',
      generateAudio: args.generateAudio,
    })
  }

  extendVideo(args: {
    prompt: string
    videos: string[]
    duration?: number
    extraRefs?: SeedanceRef25[]
    outputFormat?: SeedanceOutputFormat25
    generateAudio?: boolean
  }) {
    return this.createTask({
      prompt: args.prompt,
      refs: [
        ...args.videos.map<SeedanceRef25>((url) => ({ url, role: 'reference_video' })),
        ...(args.extraRefs ?? []),
      ],
      ratio: 'adaptive',
      duration: args.duration ?? AUTO_DURATION_25,
      outputFormat: args.outputFormat ?? 'mov',
      generateAudio: args.generateAudio,
    })
  }

  firstFrame(args: {
    prompt: string
    firstFrame: string
    lastFrame?: string
    duration?: number
    generateAudio?: boolean
  }) {
    const refs: SeedanceRef25[] = [{ url: args.firstFrame, role: 'first_frame' }]
    if (args.lastFrame) refs.push({ url: args.lastFrame, role: 'last_frame' })
    return this.createTask({
      prompt: args.prompt,
      refs,
      ratio: 'adaptive',
      duration: args.duration ?? AUTO_DURATION_25,
      generateAudio: args.generateAudio,
    })
  }

  textToVideo(args: {
    prompt: string
    ratio?: SeedanceRatio25
    duration?: number
    resolution?: SeedanceResolution25
    generateAudio?: boolean
  }) {
    return this.createTask({
      prompt: args.prompt,
      ratio: args.ratio ?? '16:9',
      duration: args.duration ?? AUTO_DURATION_25,
      resolution: args.resolution,
      generateAudio: args.generateAudio,
    })
  }

  multimodalRef(args: {
    prompt: string
    refs: SeedanceRef25[]
    ratio?: SeedanceRatio25
    duration?: number
    resolution?: SeedanceResolution25
    generateAudio?: boolean
  }) {
    return this.createTask({
      prompt: args.prompt,
      refs: args.refs,
      ratio: args.ratio ?? '16:9',
      duration: args.duration ?? AUTO_DURATION_25,
      resolution: args.resolution,
      generateAudio: args.generateAudio,
    })
  }

  // ─── Draft mode (two-step: cheap 480p preview → 1080p final) ──────────────

  /**
   * Step 1 — generate a 480p DRAFT preview. The returned taskId is the draft
   * task id (valid 7 days); pass it to finalFromDraft() for the 1080p final.
   */
  draft(args: {
    prompt: string
    refs?: SeedanceRef25[]
    ratio?: SeedanceRatio25
    duration?: number
    generateAudio?: boolean
  }) {
    return this.createTask({
      prompt: args.prompt,
      refs: args.refs,
      ratio: args.ratio ?? '16:9',
      duration: args.duration ?? AUTO_DURATION_25,
      resolution: '480p', // draft step is 480p-only
      generateAudio: args.generateAudio,
      draft: true,
    })
  }

  /**
   * Step 2 — render the 1080p FINAL from a draft task id. The model reuses the
   * draft's prompt, assets, seed, audio, ratio and duration; only output knobs
   * may be set here.
   */
  finalFromDraft(
    draftTaskId: string,
    opts?: { outputFormat?: SeedanceOutputFormat25; watermark?: boolean; callbackUrl?: string },
  ) {
    return this.createTask({
      prompt: '',
      draftTaskId,
      resolution: '1080p',
      outputFormat: opts?.outputFormat,
      watermark: opts?.watermark,
      callbackUrl: opts?.callbackUrl,
    })
  }
}
