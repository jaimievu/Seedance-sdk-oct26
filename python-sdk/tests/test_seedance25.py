"""Seedance 2.5 support tests (added on top of Mittul's SDK)."""
from __future__ import annotations

import pytest

from seedance import SeedanceClient
from seedance.exceptions import ValidationError
from seedance.config import MODELS, SEEDANCE_25_MODEL, model_ref_caps
from seedance.tasktype25 import classify_task_25, check_task_type_25


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("ARK_API_KEY", "test-key")
    monkeypatch.setenv("ARK_AK", "test-ak")
    monkeypatch.setenv("ARK_SK", "test-sk")
    return SeedanceClient()


# ── registry ──────────────────────────────────────────────────────────────
def test_25_registered():
    assert SEEDANCE_25_MODEL in MODELS
    caps = MODELS[SEEDANCE_25_MODEL]
    assert caps["resolutions"] == ["480p", "720p"]
    assert caps["duration_range"] == [4, 30]
    assert "mov" in caps["output_formats"]
    assert model_ref_caps(SEEDANCE_25_MODEL) == {
        "images": 30, "videos": 10, "audios": 10, "total": 50,
    }


# ── classifier ────────────────────────────────────────────────────────────
@pytest.mark.parametrize("prompt,roles,expected", [
    ("a cat", [], "text_to_video"),
    ("x", ["first_frame"], "first_last_frame"),
    ("remove the passerby in @Video1", ["reference_video"], "video_edit"),
    ("extend @Video1 backward", ["reference_video"], "video_extend"),
    ("an ad like @Image1", ["reference_image"], "reference_to_video"),
    ("continue the story and add snow", ["reference_video"], "video_extend"),
])
def test_classify(prompt, roles, expected):
    assert classify_task_25(prompt, roles) == expected


def test_check_edit_constraints():
    v = check_task_type_25("remove @Video1", ["reference_video"], ratio="16:9", duration=8)
    assert any("adaptive" in x for x in v)
    assert any("duration=-1" in x for x in v)
    assert check_task_type_25("remove @Video1", ["reference_video"], ratio="adaptive", duration=-1) == []


# ── model resolution ──────────────────────────────────────────────────────
def test_resolve_25_alias(client):
    assert client._resolve_model("2.5", False) == SEEDANCE_25_MODEL
    assert client._resolve_model(None, False) == "dreamina-seedance-2-0-260128"


# ── validation surfaced through public API (raises before any HTTP call) ──
def test_25_rejects_1080p(client):
    with pytest.raises(ValidationError, match="Invalid resolution"):
        client.submit_text_to_video("x", ratio="16:9", duration=8, resolution="1080p", model="2.5")


def test_25_allows_auto_duration_and_mov(client):
    # -1 duration + mov must pass validation (will then fail later at HTTP, which
    # we don't reach here because we only assert validation doesn't raise).
    import seedance.client as m
    from unittest.mock import patch
    with patch.object(m, "request_with_retry", return_value={"id": "cgt-1", "status": "queued"}):
        r = client.submit_text_to_video(
            "a cat", ratio="16:9", duration=-1, resolution="720p",
            model="2.5", output_format="mov",
        )
    assert r.task_id == "cgt-1"


def test_25_edit_wrong_params_raises(client):
    with pytest.raises(ValidationError, match="adaptive"):
        client.submit_image_to_video(
            "Remove the passerby in @Video1", video_urls=["https://x/src.mov"],
            ratio="16:9", duration=8, model="2.5",
        )


def test_25_allows_audio_only(client):
    import seedance.client as m
    from unittest.mock import patch
    with patch.object(m, "request_with_retry", return_value={"id": "cgt-a", "status": "queued"}):
        r = client.submit_image_to_video(
            "sing to @Audio1", audio_urls=["https://x/a.wav"],
            ratio="16:9", duration=8, model="2.5",
        )
    assert r.task_id == "cgt-a"


def test_20_rejects_audio_only(client):
    with pytest.raises(ValidationError, match="audio-only"):
        client.submit_image_to_video(
            "sing to @Audio1", audio_urls=["https://x/a.wav"],
            ratio="16:9", duration=8,  # default model = 2.0
        )
