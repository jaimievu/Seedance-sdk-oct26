// Seedance 2.5 — isomorphic types, constants, and validation.
//
// Encodes the doc constraints so callers get SYNCHRONOUS errors instead of the
// asynchronous `InvalidParameter.TaskTypeConstraint` returned after the queue
// picks the task up.
//
// Docs referenced:
// - Create task API:            https://console.byteplus.com/ark/region:ap-southeast-1/docs/ModelArk/1520757
// - Seedance 2.5 tutorial:      https://docs.byteplus.com/en/docs/ModelArk/2607688

// ─── Model ─────────────────────────────────────────────────────────────────
export const SEEDANCE_25_MODEL_ID = 'dreamina-seedance-2-5-260628'

// ─── Reference roles / kinds ───────────────────────────────────────────────
// `first_frame` / `last_frame` (keyframe mode) and `reference_*` (subject/style
// mode) are MUTUALLY EXCLUSIVE within one call.
export const REF_ROLES_25 = [
  'first_frame',
  'last_frame',
  'reference_image',
  'reference_video',
  'reference_audio',
] as const
export type RefRole25 = (typeof REF_ROLES_25)[number]

export type RefKind25 = 'image' | 'video' | 'audio'

export interface SeedanceRef25 {
  url: string // publicly readable URL (TOS public-read recommended) OR asset://…
  role: RefRole25
  kind?: RefKind25 // default is derived from role: reference_audio → audio, etc.
}

/** Derive the kind (image/video/audio) that matches a role. */
export function kindForRole(role: RefRole25): RefKind25 {
  if (role === 'reference_video') return 'video'
  if (role === 'reference_audio') return 'audio'
  return 'image' // first_frame, last_frame, reference_image
}

// ─── Ratios / resolutions / duration ───────────────────────────────────────
export const SEEDANCE_25_RATIOS = [
  '21:9',
  '16:9',
  '4:3',
  '1:1',
  '3:4',
  '9:16',
  'adaptive',
] as const
export type SeedanceRatio25 = (typeof SEEDANCE_25_RATIOS)[number]

// Seedance 2.5 supports up to 1080p (no 4K). 1080p output is 10-bit color depth
// + H.265/HEVC encoding (per the 2.5 tutorial, updated 2026-09-15).
export const SEEDANCE_25_RESOLUTIONS = ['480p', '720p', '1080p'] as const
export type SeedanceResolution25 = (typeof SEEDANCE_25_RESOLUTIONS)[number]

export const SEEDANCE_25_OUTPUT_FORMATS = ['mp4', 'mov'] as const
export type SeedanceOutputFormat25 = (typeof SEEDANCE_25_OUTPUT_FORMATS)[number]

// Pixel dims by (resolution, ratio) as printed in the 2.5 tutorial.
export const SEEDANCE_25_DIMS: Record<
  SeedanceResolution25,
  Partial<Record<SeedanceRatio25, [number, number]>>
> = {
  '480p': {
    '16:9': [854, 480],
    '4:3':  [752, 560],
    '1:1':  [640, 640],
    '3:4':  [560, 752],
    '9:16': [480, 854],
    '21:9': [992, 432],
  },
  '720p': {
    '16:9': [1280, 720],
    '4:3':  [1112, 834],
    '1:1':  [960, 960],
    '3:4':  [834, 1112],
    '9:16': [720, 1280],
    '21:9': [1470, 630],
  },
  '1080p': {
    '16:9': [1920, 1080],
    '4:3':  [1664, 1248],
    '1:1':  [1440, 1440],
    '3:4':  [1248, 1664],
    '9:16': [1080, 1920],
    '21:9': [2206, 946],
  },
}

// Duration bounds.
export const MIN_DURATION_25 = 4
export const MAX_DURATION_25 = 30
export const AUTO_DURATION_25 = -1 // model picks

// ─── Reference caps (hard input limits) ────────────────────────────────────
export const CAPS_25 = {
  images: 30,
  videos: 10,
  audios: 10,
  totalRefs: 50,
  totalVideoSeconds: 30,
  totalAudioSeconds: 30,
  singleClipMinSeconds: 2,
  singleClipMaxSeconds: 30,
  imageBytes: 30 * 1024 * 1024,
  audioBytes: 15 * 1024 * 1024,
  videoBytes: 200 * 1024 * 1024,
  requestBodyBytes: 64 * 1024 * 1024,
} as const

export const NATIVE_LANGUAGES_25 = [
  'Chinese', 'English', 'Spanish', 'Indonesian', 'Malay',
  'Thai', 'Arabic', 'Portuguese', 'Vietnamese', 'Japanese', 'Korean',
] as const

// ─── Task-type classification ──────────────────────────────────────────────
export type TaskType25 =
  | 'text_to_video'
  | 'reference_to_video'
  | 'video_edit'
  | 'video_extend'
  | 'first_last_frame'
  | 'final_from_draft' // step 2 of draft mode: render a 1080p final from a draft task id

const EDIT_TRIGGERS = [
  /\bedit(?:s|ed|ing)?\s+(?:the\s+)?video\b/i,
  /\bvideo\s+edit(?:s|ing)?\b/i,
  /\b(?:add|adds|adding)\b/i,
  /\b(?:delete|deletes|deleting|remove|removes|removing)\b/i,
  /\b(?:modify|modifies|modifying|replace|replaces|replacing|change|changes|changing|redraw|repair|repaint)\b/i,
  /编辑视频|添加|删除|修改|替换|替代|重绘|修复/,
]
const EXTEND_TRIGGERS = [
  /\bextend(?:s|ed|ing)?\s+(?:forward|backward|@?video)/i,
  /\bcontinue(?:s|d|ing)?\s+(?:the\s+)?(?:story|video|scene|@?video)/i,
  /\b(?:extend|continue)\s+the\s+(?:next|previous|last|following)\s+\d+\s*(?:s|second|seconds)/i,
  /(向前|向后)?延伸|接下去|续写|接续|前 ?\d+ ?秒|后 ?\d+ ?秒/,
]

function anyMatch(text: string, patterns: RegExp[]): boolean {
  return patterns.some((p) => p.test(text))
}

/**
 * Classify a request into one of Seedance 2.5's five task types the same way
 * the server will. `content.role` first, then prompt-intent keywords.
 */
export function classifyTask25(prompt: string, refs: SeedanceRef25[] = []): TaskType25 {
  const roles = refs.map((r) => r.role)
  if (roles.some((r) => r === 'first_frame' || r === 'last_frame')) return 'first_last_frame'
  const hasRef = roles.some((r) => r.startsWith('reference_'))
  if (!hasRef) return 'text_to_video'
  // Extension check first because "add the next 5 seconds" looks like editing.
  if (anyMatch(prompt, EXTEND_TRIGGERS)) return 'video_extend'
  if (anyMatch(prompt, EDIT_TRIGGERS)) return 'video_edit'
  return 'reference_to_video'
}

// ─── Validation ────────────────────────────────────────────────────────────
export interface SeedanceTaskInput25 {
  prompt: string
  refs?: SeedanceRef25[]
  ratio?: SeedanceRatio25
  duration?: number
  resolution?: SeedanceResolution25
  outputFormat?: SeedanceOutputFormat25
  generateAudio?: boolean
  watermark?: boolean
  cameraFixed?: boolean
  seed?: number
  returnLastFrame?: boolean
  callbackUrl?: string
  serviceTier?: 'default' | string
  priority?: number
  safetyIdentifier?: string
  executionExpiresAfter?: number
  /** Draft mode step 1: generate a cheap 480p preview. resolution must be 480p. */
  draft?: boolean
  /** Draft mode step 2: render the 1080p final from this draft task id (no refs/prompt). */
  draftTaskId?: string
  /** Trusted private-library asset ids (real-human / virtual portrait). */
  assetIds?: string[]
  /** Field name for asset ids (defaults to the client's configured field). */
  assetIdField?: string
  /** Override model id (defaults to the client's configured model). */
  model?: string
}

export class SeedanceValidationError extends Error {
  violations: string[]
  constructor(violations: string[]) {
    super(`Seedance 2.5 validation failed:\n- ${violations.join('\n- ')}`)
    this.violations = violations
    this.name = 'SeedanceValidationError'
  }
}

/**
 * Validate a 2.5 request against the task-type constraints. Returns the
 * classified task type on success; throws SeedanceValidationError listing every
 * violation on failure (matches the doc's "all violations at once" behavior).
 */
export function validate25(input: SeedanceTaskInput25): { taskType: TaskType25 } {
  const v: string[] = []
  const refs = input.refs ?? []
  const prompt = (input.prompt ?? '').trim()

  // ── Draft mode, step 2: final-from-draft ──
  if (input.draftTaskId) {
    if (input.draft) v.push('final-from-draft cannot also set draft=true (omit draft for step 2)')
    if (input.resolution !== undefined && input.resolution !== '1080p') {
      v.push(`final-from-draft only supports resolution='1080p' (got '${input.resolution}')`)
    }
    if (refs.length) v.push('final-from-draft takes no references — the draft supplies all input assets')
    if (prompt) v.push('final-from-draft takes no prompt — it is reused from the draft task')
    for (const [field, label] of [
      ['ratio', 'ratio'], ['duration', 'duration'], ['seed', 'seed'],
      ['generateAudio', 'generate_audio'],
    ] as const) {
      if (input[field] !== undefined) v.push(`final-from-draft must omit ${label} (reused from the draft task)`)
    }
    if (v.length) throw new SeedanceValidationError(v)
    return { taskType: 'final_from_draft' }
  }

  const taskType = classifyTask25(prompt, refs)

  if (!prompt && taskType !== 'first_last_frame' && refs.length === 0) {
    v.push('prompt is required when there are no reference assets')
  }

  const imgs = refs.filter((r) => (r.kind ?? kindForRole(r.role)) === 'image').length
  const vids = refs.filter((r) => (r.kind ?? kindForRole(r.role)) === 'video').length
  const auds = refs.filter((r) => (r.kind ?? kindForRole(r.role)) === 'audio').length
  if (imgs > CAPS_25.images) v.push(`too many images: ${imgs} > ${CAPS_25.images}`)
  if (vids > CAPS_25.videos) v.push(`too many videos: ${vids} > ${CAPS_25.videos}`)
  if (auds > CAPS_25.audios) v.push(`too many audio clips: ${auds} > ${CAPS_25.audios}`)
  if (refs.length > CAPS_25.totalRefs)
    v.push(`too many references: ${refs.length} > ${CAPS_25.totalRefs}`)

  const hasKeyframe = refs.some((r) => r.role === 'first_frame' || r.role === 'last_frame')
  const hasReference = refs.some((r) => r.role.startsWith('reference_'))
  if (hasKeyframe && hasReference) {
    v.push('first_frame/last_frame roles cannot be mixed with reference_* roles in the same call')
  }
  const firstFrames = refs.filter((r) => r.role === 'first_frame').length
  const lastFrames = refs.filter((r) => r.role === 'last_frame').length
  if (firstFrames > 1) v.push(`only one first_frame allowed (got ${firstFrames})`)
  if (lastFrames > 1) v.push(`only one last_frame allowed (got ${lastFrames})`)
  if (lastFrames === 1 && firstFrames === 0)
    v.push('last_frame requires a first_frame in the same call')

  if (input.ratio !== undefined && !SEEDANCE_25_RATIOS.includes(input.ratio)) {
    v.push(`invalid ratio ${input.ratio}; must be one of ${SEEDANCE_25_RATIOS.join(', ')}`)
  }
  if (input.resolution !== undefined && !SEEDANCE_25_RESOLUTIONS.includes(input.resolution)) {
    v.push(
      `invalid resolution ${input.resolution}; 2.5 only supports ${SEEDANCE_25_RESOLUTIONS.join(', ')}`,
    )
  }
  const d = input.duration
  if (d !== undefined && d !== AUTO_DURATION_25 && (d < MIN_DURATION_25 || d > MAX_DURATION_25)) {
    v.push(`duration must be ${MIN_DURATION_25}–${MAX_DURATION_25} or -1 (got ${d})`)
  }
  if (input.outputFormat !== undefined && !SEEDANCE_25_OUTPUT_FORMATS.includes(input.outputFormat)) {
    v.push(
      `invalid output_format ${input.outputFormat}; must be one of ${SEEDANCE_25_OUTPUT_FORMATS.join(', ')}`,
    )
  }

  const ratio = input.ratio ?? 'adaptive'
  const duration = input.duration ?? AUTO_DURATION_25
  if (taskType === 'video_edit') {
    if (ratio !== 'adaptive') v.push(`video_edit requires ratio='adaptive' (got '${ratio}')`)
    if (duration !== AUTO_DURATION_25) v.push(`video_edit requires duration=-1 (got ${duration})`)
  }
  if (taskType === 'video_extend') {
    if (ratio !== 'adaptive') v.push(`video_extend requires ratio='adaptive' (got '${ratio}')`)
  }
  if (taskType === 'first_last_frame') {
    if (ratio !== 'adaptive') v.push(`first/last-frame requires ratio='adaptive' (got '${ratio}')`)
  }
  void vids // referenced above for cap check; kept for future rules

  // ── Draft mode, step 1: 480p preview only ──
  if (input.draft && input.resolution !== undefined && input.resolution !== '480p') {
    v.push(`draft mode only supports resolution='480p' (got '${input.resolution}')`)
  }

  if (v.length) throw new SeedanceValidationError(v)
  return { taskType }
}
