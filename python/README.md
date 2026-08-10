# seedance-preflight

Catch invalid **BytePlus Seedance 2.0 / 2.5** video-generation requests **before you submit them** — so you get a clear, instant error in your own code instead of waiting in the queue for the confusing asynchronous `InvalidParameter.TaskTypeConstraint`.

- **Zero double entry** — it validates the *exact request dict you already POST* to ModelArk.
- **Zero dependencies** — pure Python, 3.8+.
- **Zero hosting** — it's a library that runs inside your project, not a website.

## Install

```bash
pip install seedance-preflight
```

Or straight from git (pre-publish / private):

```bash
pip install "git+https://github.com/jaimievu/seedance-sdk-aug26.git#subdirectory=python"
```

## Use it — one line before your existing call

```python
from seedance_preflight import assert_valid

body = {
    "model": "dreamina-seedance-2-5-260628",
    "content": [
        {"type": "text", "text": "Remove the passerby in @Video1"},
        {"type": "video_url", "video_url": {"url": "https://.../src.mov"},
         "role": "reference_video"},
    ],
    "ratio": "16:9",   # ← will be flagged
    "duration": 8,     # ← will be flagged
}

assert_valid(body)                     # raises SeedancePreflightError with a clear message
resp = requests.post(url, json=body)   # your existing submit — unchanged
```

Running that raises:

```
❌ 2 problem(s)  ·  Seedance 2.5  ·  task type: video_edit
  ✗ video_edit requires ratio='adaptive' (got '16:9')
  ✗ video_edit requires duration=-1 (got 8)
```

## Or check without raising (e.g. to show a UI message)

```python
from seedance_preflight import check

result = check(body)
if not result.ok:
    print(result.report())
    # result.ok          -> False
    # result.version     -> "2.5"
    # result.task_type   -> "video_edit"
    # result.violations  -> ["video_edit requires ratio='adaptive' ...", ...]
    # result.warnings    -> [...]
```

## What it checks

Everything that would otherwise fail *after* you submit:

- **Task-type classification** — it figures out (the same way the server does) whether your request is text-to-video, reference-to-video, video edit, video extend, or first/last-frame — from your `role` tags and prompt wording.
- **Task-type constraints** — e.g. edits/extends/first-last-frame require `ratio="adaptive"`; edits require `duration=-1`.
- **Reference caps** — 2.5: 30 images / 10 videos / 10 audio / 50 total. 2.0: 9 / 3 / 3 / 15.
- **Resolution** — 2.5 supports only 480p/720p (no 1080p/4K); 2.0 flagship supports up to 4K.
- **Duration** — 2.5: 4–30s or -1; 2.0: 4–15s or -1.
- **Role mixing** — keyframe roles can't mix with reference roles; one first_frame/last_frame; last_frame needs a first_frame.
- **2.0 audio-only** — flagged (2.0 needs at least one image or video alongside audio; 2.5 allows audio-only).

It handles Seedance 2.5 and the 2.0 series automatically based on the `model` id. Unknown model ids are checked against the (stricter) 2.5 rules with a warning.

## Use it as a CI guard (optional)

Because it's just a function over a dict, you can assert your saved request templates stay valid in your test suite:

```python
def test_my_ad_template_is_valid():
    assert_valid(load_template("summer_promo.json"))
```

## Contract references

- Create task API — https://console.byteplus.com/ark/region:ap-southeast-1/docs/ModelArk/1520757
- Seedance 2.5 tutorial — https://docs.byteplus.com/en/docs/ModelArk/2607688

## Development

```bash
python3 -m unittest discover -s tests -v
```

## License

MIT
