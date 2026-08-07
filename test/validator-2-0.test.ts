import { describe, expect, it } from 'vitest'
import {
  CAPS_20,
  SEEDANCE_20_MODEL_ID,
  SeedanceValidationError20,
  kindForRole20,
  validate20,
  type SeedanceRef20,
} from '../src/validator-2-0.js'
import { buildContent20 } from '../src/client-2-0.js'

const url = (n: number, ext: string) => `https://example.com/asset-${n}.${ext}`

describe('validate20', () => {
  it('accepts a plain text-to-video request', () => {
    expect(() => validate20({ prompt: 'A cat', ratio: '16:9', duration: 8 })).not.toThrow()
  })
  it('rejects audio-only refs (2.0 needs an image or video)', () => {
    const refs: SeedanceRef20[] = [{ url: url(1, 'wav'), role: 'reference_audio' }]
    expect(() => validate20({ prompt: 'x', refs, ratio: '16:9' })).toThrow(/audio-only/)
  })
  it('rejects adaptive ratio (2.0 does not support it)', () => {
    expect(() => validate20({ prompt: 'x', ratio: 'adaptive' as any })).toThrow(/invalid ratio/)
  })
  it('enforces 9-image cap', () => {
    const refs: SeedanceRef20[] = Array.from({ length: CAPS_20.images + 1 }, (_, i) => ({
      url: url(i, 'png'),
      role: 'reference_image' as const,
    }))
    expect(() => validate20({ prompt: 'x', refs, ratio: '16:9' })).toThrow(/too many images/)
  })
  it('rejects duration > 15', () => {
    expect(() => validate20({ prompt: 'x', duration: 16 })).toThrow(/duration must be 4–15/)
  })
  it('allows -1 (auto duration)', () => {
    expect(() => validate20({ prompt: 'x', duration: -1 })).not.toThrow()
  })
  it('rejects mixing keyframe and reference_* roles', () => {
    const refs: SeedanceRef20[] = [
      { url: url(1, 'png'), role: 'first_frame' },
      { url: url(2, 'png'), role: 'reference_image' },
    ]
    expect(() => validate20({ prompt: 'x', refs, ratio: '16:9' })).toThrow(/mixed/i)
  })
  it('all violations reported at once', () => {
    try {
      validate20({ prompt: 'x', ratio: 'adaptive' as any, duration: 999 })
    } catch (e) {
      expect(e).toBeInstanceOf(SeedanceValidationError20)
      const v = (e as SeedanceValidationError20).violations
      expect(v.length).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('kindForRole20', () => {
  it('derives kind', () => {
    expect(kindForRole20('reference_video')).toBe('video')
    expect(kindForRole20('first_frame')).toBe('image')
  })
})

describe('buildContent20 + model id', () => {
  it('builds indexed content', () => {
    const refs: SeedanceRef20[] = [
      { url: url(1, 'png'), role: 'reference_image' },
      { url: url(2, 'mp4'), role: 'reference_video' },
    ]
    const { indexMap } = buildContent20('go', refs)
    expect(indexMap).toEqual({ '@Image1': url(1, 'png'), '@Video1': url(2, 'mp4') })
  })
  it('pins the 2.0 flagship model id', () => {
    expect(SEEDANCE_20_MODEL_ID).toBe('dreamina-seedance-2-0-260128')
  })
})
