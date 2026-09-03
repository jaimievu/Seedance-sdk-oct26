"""SDK-wide constants and model capability registry."""
from __future__ import annotations

import os
from pathlib import Path

__version__ = "2.0.0"

# Video generation API
BASE_URL = "https://ark.ap-southeast.bytepluses.com/api/v3"
DEFAULT_MODEL = "dreamina-seedance-2-0-260128"
FAST_MODEL = "dreamina-seedance-2-0-fast-260128"
# Seedance 2.5: 30s coherent generation, up to 50 refs, mov output, audio-only
# refs, and task-type constraints (adaptive ratio / -1 duration on edit/extend).
SEEDANCE_25_MODEL = "dreamina-seedance-2-5-260628"
# Seedance 2.0 Mini: lower-cost 2.0 variant, up to 720p.
SEEDANCE_MINI_MODEL = "dreamina-seedance-2-0-mini-260615"

SUBMIT_TIMEOUT = int(os.getenv("SEEDANCE_SUBMIT_TIMEOUT", "30"))
POLL_TIMEOUT = int(os.getenv("SEEDANCE_POLL_TIMEOUT", "15"))
MAX_RETRIES = int(os.getenv("SEEDANCE_MAX_RETRIES", "3"))
INCLUDE_RAW = os.getenv("SEEDANCE_DEBUG_RAW", "").lower() in ("1", "true", "yes")

TERMINAL_STATUSES: frozenset[str] = frozenset({"succeeded", "failed", "cancelled"})
PAGE_SIZE_MAX = 50

# Multi-reference (all-round reference) budgets for Seedance 2.0.
# The create-task content[] array accepts image / video / audio reference items
# bound by their `role` field. Limits per the Seedance 2.0 reference docs.
MAX_REFERENCE_IMAGES = 9
MAX_REFERENCE_VIDEOS = 3
MAX_REFERENCE_AUDIO = 3

MODELS: dict[str, dict] = {
    "dreamina-seedance-2-0-260128": {
        "label": "Seedance 2.0 Standard",
        "alias": "standard",
        "resolutions": ["480p", "720p", "1080p", "4k"],
        "ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"],
        "duration_range": [4, 15],
        "supports_first_frame": True,
        "supports_last_frame": False,
        "supports_camerafixed": True,
        "supports_seed": True,
        "max_references": {"images": 9, "videos": 3, "audios": 3, "total": 15},
        "supports_audio_only": False,
    },
    "dreamina-seedance-2-0-fast-260128": {
        "label": "Seedance 2.0 Fast",
        "alias": "fast",
        "resolutions": ["480p", "720p"],
        "ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"],
        "duration_range": [4, 15],
        "supports_first_frame": True,
        "supports_last_frame": False,
        "supports_camerafixed": True,
        "supports_seed": True,
        "max_references": {"images": 9, "videos": 3, "audios": 3, "total": 15},
        "supports_audio_only": False,
    },
    "dreamina-seedance-2-0-mini-260615": {
        "label": "Seedance 2.0 Mini",
        "alias": "mini",
        # Mini supports up to 720p (480p / 720p).
        "resolutions": ["480p", "720p"],
        "ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"],
        "duration_range": [4, 15],
        "supports_first_frame": True,
        "supports_last_frame": False,
        "supports_camerafixed": True,
        "supports_seed": True,
        "max_references": {"images": 9, "videos": 3, "audios": 3, "total": 15},
        "supports_audio_only": False,
    },
    "dreamina-seedance-2-5-260628": {
        "label": "Seedance 2.5",
        "alias": "v2.5",
        # 2.5 supports up to 1080p (480p / 720p / 1080p).
        "resolutions": ["480p", "720p", "1080p"],
        "ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"],
        # Up to 30s coherent generation; -1 = auto.
        "duration_range": [4, 30],
        "supports_first_frame": True,
        "supports_last_frame": True,
        "supports_camerafixed": True,
        "supports_seed": True,
        "output_formats": ["mp4", "mov"],
        "max_references": {"images": 30, "videos": 10, "audios": 10, "total": 50},
        # 2.5 accepts audio-only references (no image/video required).
        "supports_audio_only": True,
        # Server infers task type from role + prompt and enforces adaptive ratio
        # / -1 duration on edit/extend/first-last. We validate this pre-submit.
        "enforce_task_type": True,
    },
}


def model_caps(model: str) -> dict:
    return MODELS.get(model, MODELS[DEFAULT_MODEL])


def model_ref_caps(model: str) -> dict:
    """Per-model reference budgets (images / videos / audios / total)."""
    return model_caps(model).get(
        "max_references",
        {
            "images": MAX_REFERENCE_IMAGES,
            "videos": MAX_REFERENCE_VIDEOS,
            "audios": MAX_REFERENCE_AUDIO,
            "total": MAX_REFERENCE_IMAGES + MAX_REFERENCE_VIDEOS + MAX_REFERENCE_AUDIO,
        },
    )


# Asset library API (HMAC-SHA256 AK/SK auth)
# Host matches the byteplus-go-sdk-v2 default endpoint (open.* prefix, not ark.*)
ASSET_HOST = "open.ap-southeast-1.byteplusapi.com"
ASSET_CONTENT_TYPE = "application/json; charset=utf-8"
ASSET_SERVICE = "ark"
ASSET_REGION = "ap-southeast-1"
ASSET_VERSION = "2024-01-01"
ASSET_POLL_INTERVAL = int(os.getenv("SEEDANCE_ASSET_POLL_INTERVAL", "10"))
ASSET_POLL_TIMEOUT = int(os.getenv("SEEDANCE_ASSET_POLL_TIMEOUT", "120"))


# TOS object storage (HMAC-SHA256 / "TOS4" V4 signing, reuses ARK_AK / ARK_SK)
# Used to upload local images to a bucket and hand back a public URL that the
# generation / asset-library APIs can fetch. Region matches the asset API.
TOS_REGION = os.getenv("SEEDANCE_TOS_REGION", "ap-southeast-1")
# Service endpoint (ListBuckets). Object requests use the virtual-hosted form
# {bucket}.{TOS_ENDPOINT}. Override the whole host with SEEDANCE_TOS_ENDPOINT.
TOS_ENDPOINT = os.getenv("SEEDANCE_TOS_ENDPOINT", f"tos-{TOS_REGION}.bytepluses.com")
TOS_SERVICE = "tos"
TOS_TIMEOUT = int(os.getenv("SEEDANCE_TOS_TIMEOUT", "120"))
# Default bucket — optional. When set, uploads use it unless overridden, so the
# caller need not be asked which bucket every time.
TOS_DEFAULT_BUCKET = os.getenv("SEEDANCE_TOS_BUCKET", "")


# AI MediaKit video-enhancement API (Bearer auth, separate host + API key)
# Docs: https://docs.byteplus.com/en/docs/byteplus-vod/ai-mediakit-create-a-video-enhancement-task
MEDIAKIT_BASE_URL = os.getenv(
    "SEEDANCE_MEDIAKIT_BASE_URL",
    "https://mediakit.ap-southeast-1.bytepluses.com/api/v1",
)
MEDIAKIT_TOOL_VERSIONS = frozenset({"standard", "professional"})
MEDIAKIT_SCENES = frozenset({"common", "ugc", "short_series", "aigc", "old_film"})
MEDIAKIT_RESOLUTIONS = frozenset({"240p", "360p", "480p", "540p", "720p", "1080p", "2k", "4k", "8k"})
MEDIAKIT_BITRATE_LEVELS = frozenset({"low", "medium", "high"})
MEDIAKIT_ENHANCE_STYLES = frozenset({"hd", "natural"})
MEDIAKIT_BIT_DEPTHS = frozenset({8, 10, 12, 16})
MEDIAKIT_RESOLUTION_LIMIT_RANGE = (128, 4320)
MEDIAKIT_FPS_RANGE = (15, 120)
MEDIAKIT_BITRATE_RANGE = (10, 150000)  # kbps
# 16-bit depth requires professional + input duration <= this (seconds).
MEDIAKIT_BIT_DEPTH_16_MAX_DURATION_S = 40
MEDIAKIT_CLIENT_TOKEN_MAXLEN = 64
# In-progress statuses vary across docs (running / processing); terminal is fixed.
MEDIAKIT_TERMINAL_STATUSES: frozenset[str] = frozenset({"completed", "failed"})

# Local idempotency cache (token -> task_id); TTL matches the server's 24h dedup window.
MEDIAKIT_CACHE_PATH = Path.home() / ".seedance" / "upscale_cache.json"
MEDIAKIT_CACHE_TTL = int(os.getenv("SEEDANCE_MEDIAKIT_CACHE_TTL", str(24 * 3600)))
