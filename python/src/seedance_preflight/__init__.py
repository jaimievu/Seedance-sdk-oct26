"""Seedance request preflight — catch bad Seedance 2.0/2.5 requests before you submit.

Typical use — drop one line in front of your existing API call:

    from seedance_preflight import assert_valid

    body = {
        "model": "dreamina-seedance-2-5-260628",
        "content": [
            {"type": "text", "text": "Remove the passerby in @Video1"},
            {"type": "video_url", "video_url": {"url": "https://.../src.mov"},
             "role": "reference_video"},
        ],
        "ratio": "16:9",   # <- will be flagged: edits require 'adaptive'
        "duration": 8,     # <- will be flagged: edits require -1
    }

    assert_valid(body)     # raises SeedancePreflightError with a clear message

Or check without raising:

    from seedance_preflight import check
    result = check(body)
    if not result.ok:
        print(result.report())
"""

from .validator import (
    AUTO_DURATION,
    CAPS_20,
    CAPS_25,
    MAX_DURATION_20,
    MAX_DURATION_25,
    MIN_DURATION,
    SEEDANCE_20_FAST_MODEL_ID,
    SEEDANCE_20_MINI_MODEL_ID,
    SEEDANCE_20_MODEL_ID,
    SEEDANCE_25_MODEL_ID,
    PreflightResult,
    SeedancePreflightError,
    assert_valid,
    check,
    classify_task,
)

__version__ = "0.1.0"

__all__ = [
    "check",
    "assert_valid",
    "classify_task",
    "PreflightResult",
    "SeedancePreflightError",
    "SEEDANCE_25_MODEL_ID",
    "SEEDANCE_20_MODEL_ID",
    "SEEDANCE_20_FAST_MODEL_ID",
    "SEEDANCE_20_MINI_MODEL_ID",
    "CAPS_25",
    "CAPS_20",
    "MIN_DURATION",
    "MAX_DURATION_25",
    "MAX_DURATION_20",
    "AUTO_DURATION",
    "__version__",
]
