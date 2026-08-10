# @seedance/sdk

TypeScript client for **BytePlus Seedance** video generation — supports both **Seedance 2.0** (series) and **Seedance 2.5**. Zero runtime dependencies. Node 18+.

- **Task-type validation** — enforces the 2.5 constraints (adaptive ratio on edit/extend/first-last, `duration=-1` on edit, ref caps, no 1080p/4K…) **before** you submit, so you get synchronous errors instead of the async `InvalidParameter.TaskTypeConstraint` returned after task classification.
- **Preset helpers** — `textToVideo`, `multimodalRef`, `editVideo`, `extendVideo`, `firstFrame` already pin the right ratio/duration for each task type.
- **Retry with backoff** — 429/5xx retried with exponential + jitter.
- **Isomorphic validators** — the type/validator surface is pure and safe to import in the browser.
- **Portrait solutions** — pass trusted asset IDs from your ModelArk private asset library via `assetIds`; the field name (`character_ids` by default) is configurable.

## Install

Once published:

```bash
npm i @seedance/sdk
```

From a git URL (private / pre-publish):

```bash
npm i "git+https://github.com/jaimievu/seedance-sdk-aug26.git"
# or a specific tag/commit
npm i "git+https://github.com/jaimievu/seedance-sdk-aug26.git#v0.1.0"
```

## Quick start — Seedance 2.5

```ts
import { Seedance25 } from '@seedance/sdk'

const seedance = new Seedance25({
  apiKey: process.env.BYTEPLUS_API_KEY!,
  // optional overrides — the defaults match the ap-southeast public docs
  // baseUrl: 'https://ark.ap-southeast.bytepluses.com/api/v3',
  // modelId: 'dreamina-seedance-2-5-260628',
  // portraitAssetIdField: 'character_ids',
  // retry: { retries: 3, baseDelayMs: 500, maxDelayMs: 8_000 },
})

// One-shot: submit → poll → return the finished task
const job = await seedance.generate({
  prompt:
    'A premium 30s steampunk sequence in a refined miniature landscape style, ' +
    'referring to @Image1 for the final brand moment.',
  refs: [{ url: 'https://cdn/…/hero.png', role: 'reference_image' }],
  ratio: '16:9',
  duration: 30,
  generateAudio: true,
})

console.log(job.status, job.videoUrl)
```

### Task presets (constraints pinned for you)

```ts
await seedance.editVideo({
  prompt: 'Remove everyone in @Video1 except the protagonist',
  video: 'https://cdn/…/src.mov',
  // ratio: 'adaptive', duration: -1, outputFormat: 'mov' — set for you
})

await seedance.extendVideo({
  prompt: 'Extend @Video1 forward — a bird flies out of the window',
  videos: ['https://cdn/…/src.mov'],
  duration: 8,
})

await seedance.firstFrame({
  prompt: 'the girl says "cheese" with a 360° orbit',
  firstFrame: 'https://cdn/…/first.jpg',
  lastFrame: 'https://cdn/…/last.jpg',
  duration: 5,
})

await seedance.textToVideo({
  prompt: 'A monochrome slow-motion crash of a coffee cup',
  ratio: '9:16',
  duration: 6,
  resolution: '720p',
})

await seedance.multimodalRef({
  prompt: 'Bright ad-film of fruit cookies referring to @Image1 and @Video1…',
  refs: [
    { url: 'https://cdn/…/hero.png', role: 'reference_image' },
    { url: 'https://cdn/…/dance.mp4', role: 'reference_video' },
    { url: 'https://cdn/…/beat.wav', role: 'reference_audio' }, // audio-only refs OK on 2.5
  ],
})
```

### Async pattern (submit now, poll later)

```ts
const created = await seedance.createTask({ prompt: 'A cat', ratio: '16:9', duration: 8 })
// … persist created.taskId; hand it to another worker / cron / webhook …
const done = await seedance.waitForTask(created.taskId, { intervalMs: 15_000 })
if (done.status === 'succeeded') download(done.videoUrl!)
```

## Quick start — Seedance 2.0

```ts
import { Seedance20 } from '@seedance/sdk'

const seedance = new Seedance20({
  apiKey: process.env.BYTEPLUS_API_KEY!,
  // Choose which 2.0 variant this instance targets:
  // modelId: 'dreamina-seedance-2-0-fast-260128',
  // modelId: 'dreamina-seedance-2-0-mini-260615',
})

const job = await seedance.generate({
  prompt: 'A serene wide shot of a mountain lake at dawn',
  ratio: '16:9',
  duration: 10,
  resolution: '1080p', // 2.0 flagship supports up to 4K; fast/mini top out at 720p
})
```

## Validation surface

Pure functions — safe to import in the browser and validate a request before shipping it to your backend:

```ts
import { validate25, classifyTask25, SeedanceValidationError } from '@seedance/sdk'

try {
  const { taskType } = validate25({
    prompt: 'Remove passersby in @Video1',
    refs: [{ url: 'https://…/src.mp4', role: 'reference_video' }],
    ratio: '16:9',   // ← wrong
    duration: 8,     // ← wrong
  })
} catch (e) {
  if (e instanceof SeedanceValidationError) {
    console.log(e.violations)
    // [
    //   "video_edit requires ratio='adaptive' (got '16:9')",
    //   "video_edit requires duration=-1 (got 8)"
    // ]
  }
}
```

## Prompt token contract

Both clients build `content` parts with the sd25-pe convention — references are cited in prompts as `@Image1`, `@Video1`, `@Audio1` with per-kind counters. `createTask` returns an `indexMap` so you can verify prompt tokens ↔ URLs before submitting:

```ts
const { taskId, indexMap } = await seedance.createTask({ prompt, refs })
// indexMap → { '@Image1': 'https://…/hero.png', '@Video1': 'https://…/beat.mp4' }
```

## Error shape

`HttpError` carries the raw ModelArk response body and (when the body is JSON) an `errorCode` for programmatic handling:

```ts
try { await seedance.createTask({ … }) } catch (e) {
  if (e.errorCode === 'InvalidParameter.TaskTypeConstraint') { /* … */ }
}
```

## Contract references

- Create task API — [ModelArk 1520757](https://console.byteplus.com/ark/region:ap-southeast-1/docs/ModelArk/1520757)
- Seedance 2.5 tutorial — [ModelArk 2607688](https://docs.byteplus.com/en/docs/ModelArk/2607688)
- Prompt-optimization skill — `sd25-pe` (installable via `npx skills add`)

## Development

```bash
npm install
npm run typecheck
npm test
npm run build     # emits dist/*.js + dist/*.d.ts
```

## License

MIT
