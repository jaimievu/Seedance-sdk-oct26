"""Seedance 2.5 task-type classification + constraint checks.

Seedance 2.5 does not take a `mode` parameter — the server infers one of five
task types from the reference roles and the prompt wording, then enforces
constraints (edit/extend/first-last require ratio='adaptive'; edit also requires
duration=-1). Violations otherwise surface as an *asynchronous*
`InvalidParameter.TaskTypeConstraint` after the task is queued. We classify the
same way and check up front so callers get a clear, synchronous error.
"""
from __future__ import annotations

import re
from typing import Iterable, List

AUTO_DURATION = -1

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

_KEYFRAME_ROLES = {"first_frame", "last_frame"}
_REFERENCE_ROLES = {"reference_image", "reference_video", "reference_audio"}


def _any_match(text: str, patterns: List[str]) -> bool:
    return any(re.search(p, text, re.IGNORECASE) for p in patterns)


def classify_task_25(prompt: str, roles: Iterable[str]) -> str:
    """Return one of: text_to_video, reference_to_video, video_edit,
    video_extend, first_last_frame."""
    roles = list(roles)
    if any(r in _KEYFRAME_ROLES for r in roles):
        return "first_last_frame"
    if not any(r in _REFERENCE_ROLES for r in roles):
        return "text_to_video"
    if _any_match(prompt, _EXTEND_TRIGGERS):
        return "video_extend"
    if _any_match(prompt, _EDIT_TRIGGERS):
        return "video_edit"
    return "reference_to_video"


def check_task_type_25(
    prompt: str,
    roles: Iterable[str],
    *,
    ratio: str,
    duration: int,
) -> List[str]:
    """Return a list of plain-English constraint violations (empty if valid)."""
    task_type = classify_task_25(prompt, roles)
    violations: List[str] = []
    if task_type == "video_edit":
        if ratio != "adaptive":
            violations.append("video_edit requires ratio='adaptive' (got %r)" % ratio)
        if duration != AUTO_DURATION:
            violations.append("video_edit requires duration=-1 (got %s)" % duration)
    elif task_type == "video_extend":
        if ratio != "adaptive":
            violations.append("video_extend requires ratio='adaptive' (got %r)" % ratio)
    elif task_type == "first_last_frame":
        if ratio != "adaptive":
            violations.append(
                "first/last-frame requires ratio='adaptive' (got %r)" % ratio
            )
    return violations
