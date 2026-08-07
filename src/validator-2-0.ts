// Seedance 2.0 series — isomorphic types, constants, and validation.
//
// 2.0 supports fewer references than 2.5 and does NOT support audio-only refs
// (audio must accompany at least one image or video). It has no adaptive ratio,
// no mov output, and duration tops out lower.

export const SEEDANCE_20_MODEL_ID = 'dreamina-seedance-2-0-260128'
export const SEEDANCE_20_FAST_MODEL_ID = 'dreamina-seedance-2-0-fast-260128'
export const SEEDANCE_20_MINI_MODEL_ID = 'dreamina-seedance-2-0-mini-260615'

// first_frame / last_frame (keyframe mode) and reference_* (subject/style
// mode) are MUTUALLY EXCLUSIVE within one call, same as 2.5.
export const REF_ROLES_20 = [
  'first_frame',
  'last_frame',
  'reference_image',
  'reference_video',
  'reference_audio',
] as const
export type RefRole20 = (typeof REF_ROLES_20)[number]

export type RefKind20 = 'image' | 'video' | 'audio'

export interface SeedanceRef20 {
  url: string
  role: RefRole20
  kind?: RefKind20
}

export function kindForRole20(role: RefRole20): RefKind20 {
  if (role === 'reference_video') return 'video'
  if (role === 'reference_audio') return 'audio'
  return 'image'
}

// 2.0 series accepts the same six ratios as 2.5 but NO 'adaptive'.
export const SEEDANCE_20_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const
export type SeedanceRatio20 = (typeof SEEDANCE_20_RATIOS)[number]

// The flagship model supports 1080p and 4k too; fast/mini only 480p/720p.
export const SEEDANCE_20_RESOLUTIONS = ['480p', '720p', '1080p', '4k'] as const
export type SeedanceResolution20 = (typeof SEEDANCE_20_RESOLUTIONS)[number]
export const SEEDANCE_20_FAST_MINI_RESOLUTIONS = ['480p', '720p'] as const

export const MIN_DURATION_20 = 4
export const MAX_DURATION_20 = 15
export const AUTO_DURATION_20 = -1

// 2.0 caps (per the 2.5 tutorial's capability matrix).
export const CAPS_20 = {
  images: 9,
  videos: 3,
  audios: 3,
  totalRefs: 15,
} as const

export interface SeedanceTaskInput20 {
  prompt: string
  refs?: SeedanceRef20[]
  ratio?: SeedanceRatio20
  duration?: number
  resolution?: SeedanceResolution20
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
  assetIds?: string[]
  assetIdField?: string
  model?: string
}

export class SeedanceValidationError20 extends Error {
  violations: string[]
  constructor(violations: string[]) {
    super(`Seedance 2.0 validation failed:\n- ${violations.join('\n- ')}`)
    this.violations = violations
    this.name = 'SeedanceValidationError20'
  }
}

export function validate20(input: SeedanceTaskInput20): void {
  const v: string[] = []
  const refs = input.refs ?? []
  const prompt = (input.prompt ?? '').trim()

  // 2.0 requires at least one reference image or video for reference-to-video;
  // pure audio-only is not supported.
  const imgs = refs.filter((r) => (r.kind ?? kindForRole20(r.role)) === 'image').length
  const vids = refs.filter((r) => (r.kind ?? kindForRole20(r.role)) === 'video').length
  const auds = refs.filter((r) => (r.kind ?? kindForRole20(r.role)) === 'audio').length

  if (imgs > CAPS_20.images) v.push(`too many images: ${imgs} > ${CAPS_20.images}`)
  if (vids > CAPS_20.videos) v.push(`too many videos: ${vids} > ${CAPS_20.videos}`)
  if (auds > CAPS_20.audios) v.push(`too many audio clips: ${auds} > ${CAPS_20.audios}`)
  if (refs.length > CAPS_20.totalRefs)
    v.push(`too many references: ${refs.length} > ${CAPS_20.totalRefs}`)

  // Audio-only refs are not supported on 2.0.
  if (auds > 0 && imgs === 0 && vids === 0) {
    v.push('Seedance 2.0 does not support audio-only references — include at least one image or video')
  }
  // Requests with only audio refs and no prompt are invalid.
  if (!prompt && refs.length === 0) v.push('prompt is required when there are no reference assets')

  // Role mixing.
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

  if (input.ratio !== undefined && !SEEDANCE_20_RATIOS.includes(input.ratio)) {
    v.push(`invalid ratio ${input.ratio}; must be one of ${SEEDANCE_20_RATIOS.join(', ')}`)
  }
  if (input.resolution !== undefined && !SEEDANCE_20_RESOLUTIONS.includes(input.resolution)) {
    v.push(`invalid resolution ${input.resolution}; must be one of ${SEEDANCE_20_RESOLUTIONS.join(', ')}`)
  }
  const d = input.duration
  if (d !== undefined && d !== AUTO_DURATION_20 && (d < MIN_DURATION_20 || d > MAX_DURATION_20)) {
    v.push(`duration must be ${MIN_DURATION_20}–${MAX_DURATION_20} or -1 (got ${d})`)
  }

  if (v.length) throw new SeedanceValidationError20(v)
}
