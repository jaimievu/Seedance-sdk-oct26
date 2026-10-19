"""Seedance 2.0 / 2.5 request preflight validator.

Accepts the *exact request body* you already send to the ModelArk
`POST /contents/generations/tasks` endpoint (a plain dict), so there is no
double entry: validate the same object you're about to POST.

Docs:
- Create task API:       https://console.byteplus.com/ark/region:ap-southeast-1/docs/ModelArk/1520757
- Seedance 2.5 tutorial: https://docs.byteplus.com/en/docs/ModelArk/2607688
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

# ─── Model ids ───────────────────────────────────────────────────────────────
SEEDANCE_25_MODEL_ID = "dreamina-seedance-2-5-260628"
SEEDANCE_20_MODEL_ID = "dreamina-seedance-2-0-260128"
SEEDANCE_20_FAST_MODEL_ID = "dreamina-seedance-2-0-fast-260128"
SEEDANCE_20_MINI_MODEL_ID = "dreamina-seedance-2-0-mini-260615"

_SEEDANCE_25_IDS = {SEEDANCE_25_MODEL_ID}
_SEEDANCE_20_IDS = {
    SEEDANCE_20_MODEL_ID,
    SEEDANCE_20_FAST_MODEL_ID,
    SEEDANCE_20_MINI_MODEL_ID,
}

# ─── Constants ───────────────────────────────────────────────────────────────
RATIOS_25 = {"21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"}
RATIOS_20 = {"21:9", "16:9", "4:3", "1:1", "3:4", "9:16"}  # no 'adaptive'
RES_25 = {"480p", "720p", "1080p"}  # 2.5 1080p = 10-bit / H.265 (no 4K)
RES_20 = {"480p", "720p", "1080p", "4k"}
OUTPUT_FORMATS_25 = {"mp4", "mov"}

MIN_DURATION = 4
MAX_DURATION_25 = 30
MAX_DURATION_20 = 15
AUTO_DURATION = -1

CAPS_25 = {"images": 30, "videos": 10, "audios": 10, "total": 50}
CAPS_20 = {"images": 9, "videos": 3, "audios": 3, "total": 15}

REFERENCE_ROLES = {"reference_image", "reference_video", "reference_audio"}
KEYFRAME_ROLES = {"first_frame", "last_frame"}

# Keyword triggers (English + Chinese) used to split reference tasks into
# edit / extend, matching the server's 2-step determination.
_EDIT_TRIGGERS = [
    r"\bedit(?:s|ed|ing)?\s+(?:the\s+)?video\b",
    r"\bvideo\s+edit(?:s|ing)?\b",
    r"\b(?:add|adds|adding)\b",
    r"\b(?:delete|deletes|deleting|remove|removes|removing)\b",
    r"\b(?:modify|modifies|modifying|replace|replaces|replacing|change|changes|changing|redraw|repair|repaint)\b",
    r"编辑视频|添加|删除|修改|替换|替代|重绘|修复",
]
_EXTEND_TRIGGERS = [
    r"\bextend(?:s|ed|ing)?\s+(?:forward|backward|@?video)",
    r"\bcontinue(?:s|d|ing)?\s+(?:the\s+)?(?:story|video|scene|@?video)",
    r"\b(?:extend|continue)\s+the\s+(?:next|previous|last|following)\s+\d+\s*(?:s|second|seconds)",
    r"(?:向前|向后)?延伸|接下去|续写|接续|前 ?\d+ ?秒|后 ?\d+ ?秒",
]


def _any_match(text: str, patterns: List[str]) -> bool:
    return any(re.search(p, text, re.IGNORECASE) for p in patterns)


# ─── Result types ────────────────────────────────────────────────────────────
@dataclass
class PreflightResult:
    """Outcome of a preflight check.

    `ok` is True when there are no violations. `task_type` is how Seedance will
    classify the request. `violations` are plain-English problems (empty if ok).
    `warnings` are non-blocking cautions worth surfacing.
    """

    ok: bool
    version: str  # "2.5" | "2.0" | "unknown"
    task_type: str
    violations: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)

    def report(self) -> str:
        """A friendly, printable summary."""
        head = "✅ Looks good" if self.ok else f"❌ {len(self.violations)} problem(s)"
        lines = [f"{head}  ·  Seedance {self.version}  ·  task type: {self.task_type}"]
        for v in self.violations:
            lines.append(f"  ✗ {v}")
        for w in self.warnings:
            lines.append(f"  ⚠ {w}")
        return "\n".join(lines)


class SeedancePreflightError(ValueError):
    """Raised by `assert_valid` when a request would be rejected."""

    def __init__(self, result: PreflightResult):
        self.result = result
        self.violations = result.violations
        super().__init__(result.report())


# ─── Content parsing ─────────────────────────────────────────────────────────
def _parse_content(content: Any) -> Tuple[str, List[str]]:
    """Return (prompt_text, roles) from the request's `content` list.

    Tolerant of the shapes Seedance accepts: a list of parts, each a dict with
    a `type` ("text"/"image_url"/"video_url"/"audio_url") and optional `role`.
    """
    prompt_parts: List[str] = []
    roles: List[str] = []
    if isinstance(content, str):
        return content, []
    if not isinstance(content, list):
        return "", []
    for part in content:
        if not isinstance(part, dict):
            continue
        ptype = part.get("type")
        if ptype == "text" and isinstance(part.get("text"), str):
            prompt_parts.append(part["text"])
        elif ptype in ("image_url", "video_url", "audio_url"):
            roles.append(str(part.get("role", "")))
    return "\n".join(prompt_parts), roles


def _kind_of_role(role: str) -> str:
    if role == "reference_video":
        return "video"
    if role == "reference_audio":
        return "audio"
    return "image"  # first_frame, last_frame, reference_image


def classify_task(prompt: str, roles: List[str]) -> str:
    """Classify into one of the five Seedance task types (server-equivalent)."""
    if any(r in KEYFRAME_ROLES for r in roles):
        return "first_last_frame"
    if not any(r in REFERENCE_ROLES for r in roles):
        return "text_to_video"
    if _any_match(prompt, _EXTEND_TRIGGERS):
        return "video_extend"
    if _any_match(prompt, _EDIT_TRIGGERS):
        return "video_edit"
    return "reference_to_video"


def _detect_version(model: str) -> str:
    if model in _SEEDANCE_25_IDS or "2-5" in model or "2.5" in model:
        return "2.5"
    if model in _SEEDANCE_20_IDS or "2-0" in model or "2.0" in model:
        return "2.0"
    return "unknown"


def _has_draft_task(content: Any) -> bool:
    """True if content carries a draft_task part (draft mode step 2)."""
    if isinstance(content, list):
        return any(isinstance(p, dict) and p.get("type") == "draft_task" for p in content)
    return False


# ─── The check ───────────────────────────────────────────────────────────────
def check(request: Dict[str, Any]) -> PreflightResult:
    """Validate a ModelArk video-generation request body.

    Pass the same dict you would POST. Returns a PreflightResult; never raises
    on a bad request (use `assert_valid` if you want an exception instead).
    """
    violations: List[str] = []
    warnings: List[str] = []

    model = str(request.get("model", ""))
    version = _detect_version(model)
    if not model:
        violations.append("missing 'model' id")

    prompt, roles = _parse_content(request.get("content"))
    task_type = classify_task(prompt, roles)

    ratio = request.get("ratio")
    duration = request.get("duration")
    resolution = request.get("resolution")
    output_format = request.get("output_format")

    imgs = sum(1 for r in roles if _kind_of_role(r) == "image")
    vids = sum(1 for r in roles if _kind_of_role(r) == "video")
    auds = sum(1 for r in roles if _kind_of_role(r) == "audio")
    total = len(roles)

    draft = request.get("draft") is True

    # ── Draft mode, step 2: final-from-draft ──
    if _has_draft_task(request.get("content")):
        fv: List[str] = []
        if draft:
            fv.append("final-from-draft cannot also set draft=true")
        if resolution is not None and resolution != "1080p":
            fv.append("final-from-draft only supports resolution='1080p' (got '%s')" % resolution)
        if total:
            fv.append("final-from-draft takes no references")
        if prompt:
            fv.append("final-from-draft takes no prompt (reused from the draft task)")
        for key, label in (("ratio", "ratio"), ("duration", "duration"), ("seed", "seed"), ("generate_audio", "generate_audio")):
            if request.get(key) is not None:
                fv.append("final-from-draft must omit %s (reused from the draft task)" % label)
        return PreflightResult(
            ok=len(fv) == 0, version=version, task_type="final_from_draft",
            violations=fv, warnings=warnings,
        )

    caps = CAPS_25 if version != "2.0" else CAPS_20
    if imgs > caps["images"]:
        violations.append("too many images: %d > %d" % (imgs, caps["images"]))
    if vids > caps["videos"]:
        violations.append("too many videos: %d > %d" % (vids, caps["videos"]))
    if auds > caps["audios"]:
        violations.append("too many audio clips: %d > %d" % (auds, caps["audios"]))
    if total > caps["total"]:
        violations.append("too many references: %d > %d" % (total, caps["total"]))

    # Role mixing (both versions).
    has_keyframe = any(r in KEYFRAME_ROLES for r in roles)
    has_reference = any(r in REFERENCE_ROLES for r in roles)
    if has_keyframe and has_reference:
        violations.append(
            "first_frame/last_frame cannot be mixed with reference_* roles in one request"
        )
    if roles.count("first_frame") > 1:
        violations.append("only one first_frame allowed")
    if roles.count("last_frame") > 1:
        violations.append("only one last_frame allowed")
    if roles.count("last_frame") == 1 and roles.count("first_frame") == 0:
        violations.append("last_frame requires a first_frame in the same request")

    if not prompt and total == 0:
        violations.append("prompt is required when there are no reference assets")

    if version == "2.0":
        _check_20(
            violations, task_type, ratio, duration, resolution, imgs, vids, auds
        )
    else:
        # Treat 2.5 and unknown with the (stricter) 2.5 rules; warn on unknown.
        if version == "unknown":
            warnings.append(
                "unrecognized model id '%s' — checked against Seedance 2.5 rules" % model
            )
        _check_25(
            violations, task_type, ratio, duration, resolution, output_format, draft
        )

    return PreflightResult(
        ok=len(violations) == 0,
        version=version,
        task_type=task_type,
        violations=violations,
        warnings=warnings,
    )


def _check_25(violations, task_type, ratio, duration, resolution, output_format, draft=False):
    if ratio is not None and ratio not in RATIOS_25:
        violations.append(
            "invalid ratio '%s'; must be one of %s"
            % (ratio, ", ".join(sorted(RATIOS_25)))
        )
    if resolution is not None and resolution not in RES_25:
        violations.append(
            "invalid resolution '%s'; Seedance 2.5 supports 480p, 720p, 1080p (no 4K)" % resolution
        )
    # Draft mode step 1 can only produce 480p.
    if draft and resolution is not None and resolution != "480p":
        violations.append("draft mode only supports resolution='480p' (got '%s')" % resolution)
    if (
        duration is not None
        and duration != AUTO_DURATION
        and (duration < MIN_DURATION or duration > MAX_DURATION_25)
    ):
        violations.append(
            "duration must be %d–%d or -1 (got %s)"
            % (MIN_DURATION, MAX_DURATION_25, duration)
        )
    if output_format is not None and output_format not in OUTPUT_FORMATS_25:
        violations.append("invalid output_format '%s'; must be mp4 or mov" % output_format)

    eff_ratio = ratio if ratio is not None else "adaptive"
    eff_duration = duration if duration is not None else AUTO_DURATION
    if task_type == "video_edit":
        if eff_ratio != "adaptive":
            violations.append("video_edit requires ratio='adaptive' (got '%s')" % eff_ratio)
        if eff_duration != AUTO_DURATION:
            violations.append("video_edit requires duration=-1 (got %s)" % eff_duration)
    elif task_type == "video_extend":
        if eff_ratio != "adaptive":
            violations.append("video_extend requires ratio='adaptive' (got '%s')" % eff_ratio)
    elif task_type == "first_last_frame":
        if eff_ratio != "adaptive":
            violations.append(
                "first/last-frame requires ratio='adaptive' (got '%s')" % eff_ratio
            )


def _check_20(violations, task_type, ratio, duration, resolution, imgs, vids, auds):
    if ratio is not None and ratio not in RATIOS_20:
        violations.append(
            "invalid ratio '%s'; Seedance 2.0 does not support '%s' (no 'adaptive')"
            % (ratio, ratio)
        )
    if resolution is not None and resolution not in RES_20:
        violations.append("invalid resolution '%s'" % resolution)
    if (
        duration is not None
        and duration != AUTO_DURATION
        and (duration < MIN_DURATION or duration > MAX_DURATION_20)
    ):
        violations.append(
            "duration must be %d–%d or -1 (got %s)"
            % (MIN_DURATION, MAX_DURATION_20, duration)
        )
    # Audio-only refs unsupported on 2.0.
    if auds > 0 and imgs == 0 and vids == 0:
        violations.append(
            "Seedance 2.0 does not support audio-only references — include an image or video"
        )


def assert_valid(request: Dict[str, Any]) -> PreflightResult:
    """Like `check`, but raises SeedancePreflightError if the request is invalid.

    Drop this in right before your API call:

        from seedance_preflight import assert_valid
        assert_valid(body)          # raises with a clear message if bad
        resp = client.post(url, json=body)
    """
    result = check(request)
    if not result.ok:
        raise SeedancePreflightError(result)
    return result
