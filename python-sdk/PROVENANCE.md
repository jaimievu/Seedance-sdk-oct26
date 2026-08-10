# Provenance & attribution

This `python-sdk/` directory is **derived from Mittul's Seedance SDK**, originally
from the `byteplus-seedance-mcp` project (`packages/seedance-sdk`, package name
`seedance-sdk`, version 2.0.0). All of the original TOS upload, asset-library,
credential-chain, MediaKit, and HTTP/signing code is Mittul's work.

## ⚠️ Licensing — read before publishing

The upstream project **did not include a LICENSE file**. Absent a license, the
code is "all rights reserved" by default. **Do not publish this directory to a
public package registry or a public git repo without Mittul's explicit
permission** (and, ideally, a license added upstream). It is included here for
local development only until that is resolved.

## What was added on top (Seedance 2.5 support)

The following changes extend the original 2.0-only SDK to also support
Seedance 2.5, without altering the upload/credential machinery:

- `seedance/config.py` — added the `dreamina-seedance-2-5-260628` model to the
  `MODELS` registry (480p/720p only, 4–30s, `adaptive` ratio, `mov` output,
  30/10/10 reference caps, audio-only allowed); added `SEEDANCE_25_MODEL`,
  per-model `max_references`, and the `model_ref_caps()` helper.
- `seedance/tasktype25.py` — **new**: classifies a request into the five 2.5
  task types (text/reference/edit/extend/first-last) and checks the
  adaptive-ratio / `-1`-duration constraints up front, so callers get a
  synchronous error instead of the async `InvalidParameter.TaskTypeConstraint`.
- `seedance/client.py` — `submit_text_to_video`, `submit_image_to_video`, and
  `generate` now accept `model=` (e.g. `'2.5'`) and `output_format=`; duration
  `-1` (auto) is accepted; reference caps and audio-only rules are per-model;
  2.5 requests are run through the task-type check before submit.

All of Mittul's original 54 tests still pass, plus new 2.5 coverage in
`tests/test_seedance25.py`.
