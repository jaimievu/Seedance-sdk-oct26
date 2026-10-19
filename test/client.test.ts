import { describe, expect, it, vi } from 'vitest'
import { Seedance25 } from '../src/client-2-5.js'
import { Seedance20 } from '../src/client-2-0.js'
import { HttpError } from '../src/http.js'

function stubFetch(handler: (url: string, init: RequestInit) => { status: number; body: unknown }) {
  return vi.fn(async (input: any, init: any = {}) => {
    const { status, body } = handler(String(input), init)
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => JSON.stringify(body),
    } as Response
  }) as unknown as typeof fetch
}

describe('Seedance25 client (end-to-end with a stub fetch)', () => {
  it('createTask posts to /contents/generations/tasks with the pinned model + tokens', async () => {
    let seenUrl = ''
    let seenBody: any
    const fakeFetch = stubFetch((url, init) => {
      seenUrl = url
      seenBody = JSON.parse(String(init.body ?? '{}'))
      return { status: 200, body: { id: 'cgt-abc' } }
    })
    const s = new Seedance25({ apiKey: 'test-key', fetch: fakeFetch })
    const job = await s.createTask({
      prompt: 'A cat',
      ratio: '16:9',
      duration: 8,
      resolution: '720p',
      generateAudio: true,
    })
    expect(job.taskId).toBe('cgt-abc')
    expect(job.status).toBe('queued')
    expect(job.taskType).toBe('text_to_video')
    expect(seenUrl).toContain('/contents/generations/tasks')
    expect(seenBody.model).toBe('dreamina-seedance-2-5-260628')
    expect(seenBody.ratio).toBe('16:9')
    expect(seenBody.duration).toBe(8)
    expect(seenBody.resolution).toBe('720p')
    expect(seenBody.generate_audio).toBe(true)
    // No unset params leak through:
    expect(seenBody).not.toHaveProperty('output_format')
    expect(seenBody).not.toHaveProperty('watermark')
  })

  it('respects a modelId override at construction time', async () => {
    let seen: any
    const fakeFetch = stubFetch((_url, init) => {
      seen = JSON.parse(String(init.body ?? '{}'))
      return { status: 200, body: { id: 'cgt-x' } }
    })
    const s = new Seedance25({
      apiKey: 'k',
      fetch: fakeFetch,
      modelId: 'dreamina-seedance-2-5-preview-xyz',
    })
    await s.createTask({ prompt: 'x', ratio: '16:9', duration: 8 })
    expect(seen.model).toBe('dreamina-seedance-2-5-preview-xyz')
  })

  it('editVideo helper pins adaptive ratio, -1 duration, mov output', async () => {
    let seen: any
    const fakeFetch = stubFetch((_url, init) => {
      seen = JSON.parse(String(init.body ?? '{}'))
      return { status: 200, body: { id: 'cgt-edit' } }
    })
    const s = new Seedance25({ apiKey: 'k', fetch: fakeFetch })
    await s.editVideo({ prompt: 'Remove passersby in @Video1', video: 'https://x/src.mov' })
    expect(seen.ratio).toBe('adaptive')
    expect(seen.duration).toBe(-1)
    expect(seen.output_format).toBe('mov')
    expect(seen.content[1]).toMatchObject({ type: 'video_url', role: 'reference_video' })
  })

  it('draft() sends draft=true at 480p (step 1)', async () => {
    let seen: any
    const fakeFetch = stubFetch((_url, init) => {
      seen = JSON.parse(String(init.body ?? '{}'))
      return { status: 200, body: { id: 'cgt-draft' } }
    })
    const s = new Seedance25({ apiKey: 'k', fetch: fakeFetch })
    const job = await s.draft({ prompt: 'A cat' })
    expect(job.taskId).toBe('cgt-draft')
    expect(seen.draft).toBe(true)
    expect(seen.resolution).toBe('480p')
  })

  it('finalFromDraft() posts a draft_task at 1080p with no reused params (step 2)', async () => {
    let seen: any
    const fakeFetch = stubFetch((_url, init) => {
      seen = JSON.parse(String(init.body ?? '{}'))
      return { status: 200, body: { id: 'cgt-final' } }
    })
    const s = new Seedance25({ apiKey: 'k', fetch: fakeFetch })
    const job = await s.finalFromDraft('cgt-draft', { outputFormat: 'mov' })
    expect(job.taskId).toBe('cgt-final')
    expect(job.taskType).toBe('final_from_draft')
    expect(seen.resolution).toBe('1080p')
    expect(seen.output_format).toBe('mov')
    expect(seen.content[0]).toMatchObject({ type: 'draft_task', draft_task: { id: 'cgt-draft' } })
    expect(seen).not.toHaveProperty('prompt')
    expect(seen).not.toHaveProperty('duration')
    expect(seen).not.toHaveProperty('draft')
  })

  it('surfaces ModelArk error code from HttpError body', async () => {
    const fakeFetch = stubFetch(() => ({
      status: 400,
      body: { error: { code: 'InvalidParameter.TaskTypeConstraint', message: 'nope' } },
    }))
    const s = new Seedance25({
      apiKey: 'k',
      fetch: fakeFetch,
      retry: { retries: 0 }, // don't waste time retrying a synthetic 400
    })
    await expect(
      s.createTask({ prompt: 'A cat', ratio: '16:9', duration: 8 }),
    ).rejects.toMatchObject({
      name: 'HttpError',
      status: 400,
      errorCode: 'InvalidParameter.TaskTypeConstraint',
    })
  })

  it('getTask parses status + video url tolerantly', async () => {
    const fakeFetch = stubFetch(() => ({
      status: 200,
      body: { id: 'cgt-1', status: 'succeeded', content: { video_url: 'https://x/out.mp4' } },
    }))
    const s = new Seedance25({ apiKey: 'k', fetch: fakeFetch })
    const job = await s.getTask('cgt-1')
    expect(job.status).toBe('succeeded')
    expect(job.videoUrl).toBe('https://x/out.mp4')
  })
})

describe('Seedance20 client (end-to-end with a stub fetch)', () => {
  it('posts with the 2.0 flagship model id by default', async () => {
    let seen: any
    const fakeFetch = stubFetch((_url, init) => {
      seen = JSON.parse(String(init.body ?? '{}'))
      return { status: 200, body: { id: 'cgt-20' } }
    })
    const s = new Seedance20({ apiKey: 'k', fetch: fakeFetch })
    const job = await s.textToVideo({ prompt: 'x', ratio: '16:9', duration: 8 })
    expect(job.taskId).toBe('cgt-20')
    expect(seen.model).toBe('dreamina-seedance-2-0-260128')
  })

  it('rejects an invalid 2.0 duration synchronously (no HTTP call made)', async () => {
    const fakeFetch = vi.fn(async () => {
      throw new Error('fetch should not be called')
    }) as unknown as typeof fetch
    const s = new Seedance20({ apiKey: 'k', fetch: fakeFetch })
    await expect(s.createTask({ prompt: 'x', duration: 20 })).rejects.toThrow(/duration must be/)
    expect(fakeFetch).not.toHaveBeenCalled()
  })
})

describe('HttpClient', () => {
  it('throws when apiKey is missing', () => {
    expect(() => new Seedance25({ apiKey: '' })).toThrow(/apiKey is required/)
  })
  it('exports HttpError', () => {
    const e = new HttpError(500, 'boom')
    expect(e.status).toBe(500)
    expect(e.message).toContain('HTTP 500')
  })
})
