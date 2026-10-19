import { describe, expect, it } from 'vitest'
import {
  AUTO_DURATION_25,
  CAPS_25,
  SEEDANCE_25_MODEL_ID,
  SeedanceValidationError,
  classifyTask25,
  kindForRole,
  validate25,
  type SeedanceRef25,
} from '../src/validator-2-5.js'
import { buildContent25 } from '../src/client-2-5.js'

const url = (n: number, ext: string) => `https://example.com/asset-${n}.${ext}`

describe('classifyTask25', () => {
  it('text-to-video when there are no refs', () => {
    expect(classifyTask25('A dog runs on a beach')).toBe('text_to_video')
  })
  it('first_last_frame when first_frame is present', () => {
    expect(classifyTask25('anything', [{ url: url(1, 'png'), role: 'first_frame' }])).toBe(
      'first_last_frame',
    )
  })
  it('video_edit when prompt has an editing keyword', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'mp4'), role: 'reference_video' }]
    expect(classifyTask25('Remove everyone except the protagonist in @Video1', refs)).toBe(
      'video_edit',
    )
  })
  it('video_extend when prompt has an extension keyword', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'mp4'), role: 'reference_video' }]
    expect(classifyTask25('Extend @Video1 backward with the character descending', refs)).toBe(
      'video_extend',
    )
  })
  it('reference_to_video otherwise', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'png'), role: 'reference_image' }]
    expect(classifyTask25('An ad in the style of @Image1', refs)).toBe('reference_to_video')
  })
  it('prefers extend over edit when both keywords appear', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'mp4'), role: 'reference_video' }]
    expect(classifyTask25('Continue the story and add snow', refs)).toBe('video_extend')
  })
})

describe('validate25', () => {
  it('accepts a plain text-to-video request', () => {
    expect(validate25({ prompt: 'A cat', ratio: '16:9', duration: 8 }).taskType).toBe(
      'text_to_video',
    )
  })
  it('accepts 1080p (2.5 supports up to 1080p) but rejects 4k', () => {
    expect(validate25({ prompt: 'A cat', ratio: '16:9', duration: 8, resolution: '1080p' }).taskType).toBe(
      'text_to_video',
    )
    expect(() =>
      validate25({ prompt: 'A cat', ratio: '16:9', duration: 8, resolution: '4k' as any }),
    ).toThrowError(SeedanceValidationError)
  })
  it('enforces adaptive ratio + -1 duration on video_edit', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'mp4'), role: 'reference_video' }]
    expect(() =>
      validate25({ prompt: 'Remove the passerby in @Video1', refs, ratio: '16:9', duration: 8 }),
    ).toThrow(/adaptive[\s\S]*duration=-1/)
  })
  it('enforces adaptive ratio on video_extend but allows a real duration', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'mp4'), role: 'reference_video' }]
    expect(
      validate25({
        prompt: 'Extend @Video1 forward 5 seconds',
        refs,
        ratio: 'adaptive',
        duration: 8,
      }).taskType,
    ).toBe('video_extend')
    expect(() => validate25({ prompt: 'Extend @Video1 forward', refs, ratio: '16:9' })).toThrow(
      /adaptive/,
    )
  })
  it('enforces adaptive ratio on first_last_frame', () => {
    const refs: SeedanceRef25[] = [
      { url: url(1, 'png'), role: 'first_frame' },
      { url: url(2, 'png'), role: 'last_frame' },
    ]
    expect(() => validate25({ prompt: 'x', refs, ratio: '9:16' })).toThrow(/adaptive/)
    expect(validate25({ prompt: 'x', refs, ratio: 'adaptive' }).taskType).toBe('first_last_frame')
  })
  it('rejects mixing keyframe and reference_* roles', () => {
    const refs: SeedanceRef25[] = [
      { url: url(1, 'png'), role: 'first_frame' },
      { url: url(2, 'png'), role: 'reference_image' },
    ]
    expect(() => validate25({ prompt: 'x', refs, ratio: 'adaptive' })).toThrow(/mixed/i)
  })
  it('rejects last_frame without first_frame', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'png'), role: 'last_frame' }]
    expect(() => validate25({ prompt: 'x', refs, ratio: 'adaptive' })).toThrow(/first_frame/)
  })
  it('flips to video_edit when a reference_ ref + edit keyword is present', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'png'), role: 'reference_image' }]
    expect(() =>
      validate25({ prompt: 'Add a rocket to the scene based on @Image1', refs, ratio: '16:9' }),
    ).toThrow(/video_edit requires ratio='adaptive'/)
  })
  it('enforces reference caps', () => {
    const refs: SeedanceRef25[] = Array.from({ length: CAPS_25.images + 1 }, (_, i) => ({
      url: url(i, 'png'),
      role: 'reference_image' as const,
    }))
    expect(() => validate25({ prompt: 'x', refs, ratio: '16:9' })).toThrow(/too many images/)
  })
  it('accepts draft mode at 480p, rejects draft at other resolutions', () => {
    expect(validate25({ prompt: 'x', draft: true, resolution: '480p' }).taskType).toBe('text_to_video')
    expect(validate25({ prompt: 'x', draft: true }).taskType).toBe('text_to_video') // 480p implied
    expect(() => validate25({ prompt: 'x', draft: true, resolution: '720p' })).toThrow(/480p/)
  })

  it('final-from-draft requires 1080p and no reused params', () => {
    expect(validate25({ prompt: '', draftTaskId: 'cgt-abc' }).taskType).toBe('final_from_draft')
    expect(() => validate25({ prompt: '', draftTaskId: 'cgt-abc', resolution: '720p' })).toThrow(/1080p/)
    expect(() => validate25({ prompt: 'hi', draftTaskId: 'cgt-abc' })).toThrow(/no prompt/)
    expect(() => validate25({ prompt: '', draftTaskId: 'cgt-abc', duration: 8 })).toThrow(/omit duration/)
  })
})

describe('kindForRole', () => {
  it('derives kind from role', () => {
    expect(kindForRole('reference_video')).toBe('video')
    expect(kindForRole('reference_audio')).toBe('audio')
    expect(kindForRole('reference_image')).toBe('image')
    expect(kindForRole('first_frame')).toBe('image')
    expect(kindForRole('last_frame')).toBe('image')
  })
})

describe('buildContent25', () => {
  it('emits text first, then role-tagged parts, with @Image/Video/Audio tokens', () => {
    const refs: SeedanceRef25[] = [
      { url: url(1, 'png'), role: 'reference_image' },
      { url: url(2, 'mp4'), role: 'reference_video' },
      { url: url(3, 'wav'), role: 'reference_audio' },
      { url: url(4, 'png'), role: 'reference_image' },
    ]
    const { content, indexMap } = buildContent25('go', refs)
    expect(content[0]).toEqual({ type: 'text', text: 'go' })
    expect(content[1]).toMatchObject({ type: 'image_url', role: 'reference_image' })
    expect(content[2]).toMatchObject({ type: 'video_url', role: 'reference_video' })
    expect(content[3]).toMatchObject({ type: 'audio_url', role: 'reference_audio' })
    expect(indexMap).toEqual({
      '@Image1': url(1, 'png'),
      '@Video1': url(2, 'mp4'),
      '@Audio1': url(3, 'wav'),
      '@Image2': url(4, 'png'),
    })
  })
  it('omits the text part when prompt is empty (audio-only ref-to-video is legal on 2.5)', () => {
    const refs: SeedanceRef25[] = [{ url: url(1, 'wav'), role: 'reference_audio' }]
    const { content } = buildContent25('', refs)
    expect(content[0]).toMatchObject({ type: 'audio_url' })
  })
})

describe('model id + auto duration constants', () => {
  it('pins the 2.5 model id', () => {
    expect(SEEDANCE_25_MODEL_ID).toBe('dreamina-seedance-2-5-260628')
  })
  it('AUTO_DURATION_25 is -1', () => {
    expect(AUTO_DURATION_25).toBe(-1)
  })
})
