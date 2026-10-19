"""Runs with plain stdlib: `python3 -m unittest` (no pytest needed)."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from seedance_preflight import (  # noqa: E402
    assert_valid,
    check,
    classify_task,
    SeedancePreflightError,
    SEEDANCE_25_MODEL_ID,
    SEEDANCE_20_MODEL_ID,
)


def body(model, content, **kw):
    b = {"model": model, "content": content}
    b.update(kw)
    return b


def text(t):
    return {"type": "text", "text": t}


def ref(kind, role, url="https://x/a"):
    return {"type": "%s_url" % kind, "%s_url" % kind: {"url": url}, "role": role}


class TestClassify(unittest.TestCase):
    def test_text_to_video(self):
        self.assertEqual(classify_task("a cat", []), "text_to_video")

    def test_first_last_frame(self):
        self.assertEqual(classify_task("x", ["first_frame"]), "first_last_frame")

    def test_edit(self):
        self.assertEqual(
            classify_task("remove the passerby in @Video1", ["reference_video"]),
            "video_edit",
        )

    def test_extend(self):
        self.assertEqual(
            classify_task("extend @Video1 backward", ["reference_video"]),
            "video_extend",
        )

    def test_reference(self):
        self.assertEqual(
            classify_task("an ad like @Image1", ["reference_image"]),
            "reference_to_video",
        )

    def test_extend_beats_edit(self):
        self.assertEqual(
            classify_task("continue the story and add snow", ["reference_video"]),
            "video_extend",
        )


class TestCheck25(unittest.TestCase):
    def test_plain_ok(self):
        r = check(body(SEEDANCE_25_MODEL_ID, [text("a cat")], ratio="16:9", duration=8))
        self.assertTrue(r.ok)
        self.assertEqual(r.version, "2.5")
        self.assertEqual(r.task_type, "text_to_video")

    def test_edit_constraints(self):
        r = check(
            body(
                SEEDANCE_25_MODEL_ID,
                [text("remove the passerby in @Video1"), ref("video", "reference_video")],
                ratio="16:9",
                duration=8,
            )
        )
        self.assertFalse(r.ok)
        joined = " ".join(r.violations)
        self.assertIn("adaptive", joined)
        self.assertIn("duration=-1", joined)

    def test_1080p_ok_but_4k_rejected(self):
        # 2.5 supports up to 1080p (10-bit / H.265), but not 4K.
        ok = check(body(SEEDANCE_25_MODEL_ID, [text("x")], ratio="16:9", resolution="1080p"))
        self.assertTrue(ok.ok, ok.report())
        bad = check(body(SEEDANCE_25_MODEL_ID, [text("x")], ratio="16:9", resolution="4k"))
        self.assertFalse(bad.ok)

    def test_audio_only_ok_on_25(self):
        r = check(
            body(SEEDANCE_25_MODEL_ID, [ref("audio", "reference_audio")], ratio="16:9")
        )
        self.assertTrue(r.ok, r.report())

    def test_ref_cap(self):
        content = [text("x")] + [ref("image", "reference_image") for _ in range(31)]
        r = check(body(SEEDANCE_25_MODEL_ID, content, ratio="16:9"))
        self.assertFalse(r.ok)
        self.assertTrue(any("too many images" in v for v in r.violations))

    def test_role_mix_rejected(self):
        r = check(
            body(
                SEEDANCE_25_MODEL_ID,
                [text("x"), ref("image", "first_frame"), ref("image", "reference_image")],
                ratio="adaptive",
            )
        )
        self.assertFalse(r.ok)
        self.assertTrue(any("cannot be mixed" in v for v in r.violations))


class TestCheck20(unittest.TestCase):
    def test_audio_only_rejected(self):
        r = check(
            body(SEEDANCE_20_MODEL_ID, [ref("audio", "reference_audio")], ratio="16:9")
        )
        self.assertFalse(r.ok)
        self.assertTrue(any("audio-only" in v for v in r.violations))

    def test_adaptive_rejected(self):
        r = check(body(SEEDANCE_20_MODEL_ID, [text("x")], ratio="adaptive"))
        self.assertFalse(r.ok)
        self.assertTrue(any("does not support" in v for v in r.violations))

    def test_duration_cap(self):
        r = check(body(SEEDANCE_20_MODEL_ID, [text("x")], duration=16))
        self.assertFalse(r.ok)
        self.assertTrue(any("4–15" in v for v in r.violations))

    def test_1080p_ok_on_20(self):
        r = check(body(SEEDANCE_20_MODEL_ID, [text("x")], ratio="16:9", resolution="1080p"))
        self.assertTrue(r.ok, r.report())


class TestAssert(unittest.TestCase):
    def test_raises(self):
        with self.assertRaises(SeedancePreflightError):
            assert_valid(body(SEEDANCE_25_MODEL_ID, [text("x")], resolution="4k"))

    def test_passes(self):
        r = assert_valid(body(SEEDANCE_25_MODEL_ID, [text("a cat")], ratio="16:9", duration=8))
        self.assertTrue(r.ok)

    def test_unknown_model_warns(self):
        r = check(body("some-future-model", [text("a cat")], ratio="16:9"))
        self.assertEqual(r.version, "unknown")
        self.assertTrue(any("unrecognized" in w for w in r.warnings))


class TestDraftMode(unittest.TestCase):
    def test_draft_480p_ok(self):
        r = check(body(SEEDANCE_25_MODEL_ID, [text("a cat")], resolution="480p", draft=True))
        self.assertTrue(r.ok, r.report())

    def test_draft_non_480p_rejected(self):
        r = check(body(SEEDANCE_25_MODEL_ID, [text("a cat")], resolution="720p", draft=True))
        self.assertFalse(r.ok)
        self.assertTrue(any("480p" in v for v in r.violations))

    def test_final_from_draft_ok(self):
        content = [{"type": "draft_task", "draft_task": {"id": "cgt-abc"}}]
        r = check(body(SEEDANCE_25_MODEL_ID, content, resolution="1080p"))
        self.assertTrue(r.ok, r.report())
        self.assertEqual(r.task_type, "final_from_draft")

    def test_final_from_draft_requires_1080p(self):
        content = [{"type": "draft_task", "draft_task": {"id": "cgt-abc"}}]
        r = check(body(SEEDANCE_25_MODEL_ID, content, resolution="720p"))
        self.assertFalse(r.ok)
        self.assertTrue(any("1080p" in v for v in r.violations))

    def test_final_from_draft_rejects_reused_params(self):
        content = [{"type": "draft_task", "draft_task": {"id": "cgt-abc"}}]
        r = check(body(SEEDANCE_25_MODEL_ID, content, resolution="1080p", duration=8))
        self.assertFalse(r.ok)
        self.assertTrue(any("omit duration" in v for v in r.violations))


if __name__ == "__main__":
    unittest.main()
