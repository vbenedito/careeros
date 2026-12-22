"""PST-38: tests of `render.py` and `video_spec.py` (run from scripts/video: `python3 -m unittest -v test_render`).

Needs Pillow, fontTools, brotli, numpy, scipy and ffmpeg only for the tests that draw frames. The cases of
`fixtures/invalid-specs.json` are also run through the TypeScript schema (`packages/shared/src/posts.test.ts`),
so the two validators cannot drift apart unnoticed.
"""
from __future__ import annotations

import copy
import glob
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(HERE, "fixtures")
RECORDS = sorted(p for p in glob.glob(os.path.join(FIX, "*.json")) if not p.endswith("invalid-specs.json"))
HOOK = [{"text": "Hook", "accent": True}]

sys.path.insert(0, HERE)
from video_spec import SpecError, load_record, validate_spec  # noqa: E402


WIDE = [{"text": "Wide hook", "accent": True}]
EXTREMES = [
    {"template": "two_pointers", "hook": WIDE, "nums": [10, 20, 30, 40, 50, 60, 70, 99], "target": 100},
    {"template": "two_pointers", "hook": WIDE, "nums": [0, 1, 2, 3, 4, 5, 6, 99], "target": 105},
    {"template": "sliding_window", "hook": WIDE, "word": "abcdefghia"},
    {"template": "keyword_sheet", "hook": WIDE,
     "pairs": [{"keyword": "longest unique stretch", "pattern": "Dynamic programming"}] * 3},
    {"template": "keyword_sheet", "hook": WIDE,
     "pairs": [{"keyword": "number of ways to sum", "pattern": "Backtracking pass"}] * 6},
    {"template": "binary_race", "hook": WIDE, "size": 1000},
    {"template": "binary_race", "hook": WIDE, "size": 10_000_000},
]


def run(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, os.path.join(HERE, "render.py"), *args], cwd=HERE, capture_output=True,
                          text=True, timeout=600)


def _load(name: str):
    with open(os.path.join(FIX, name), encoding="utf-8") as f:
        return json.load(f)


def write_record(tmp: str, spec, **over) -> str:
    rec = {"schema": 1, "slug": "test-case", "date": "2030-02-01", "time": "19:00", "timezone": "America/Sao_Paulo",
           "pillar": "p", "format": "f", "video": {"release": "r", "asset": "a", "sha256": "0" * 64},
           "video_spec": spec, "music_license": "original:careeros_music:3", "ai_label": False, "platforms": {}}
    rec.update(over)
    path = os.path.join(tmp, "record.json")
    with open(path, "w") as f:
        json.dump(rec, f)
    return path


class SpecRules(unittest.TestCase):
    def test_PST_38_one_fixture_record_per_template(self):
        names = [load_record(p)["video_spec"]["template"] for p in RECORDS]
        self.assertEqual(sorted(names), ["binary_race", "keyword_sheet", "sliding_window", "two_pointers"])

    def test_PST_38_stem_and_seed_come_from_the_record(self):
        rec = load_record(os.path.join(FIX, "two-pointers.json"))
        self.assertEqual(rec["stem"], "2030-01-01-two-sum-sorted")
        self.assertEqual(rec["seed"], 15)

    def test_PST_38_rejects_every_invalid_spec_with_a_message(self):
        cases = _load("invalid-specs.json")
        self.assertGreater(len(cases), 30)
        for c in cases:
            with self.subTest(c["name"]):
                with self.assertRaises(SpecError) as cm:
                    validate_spec(c["video_spec"])
                self.assertIn("video_spec", str(cm.exception))

    def test_PST_38_a_render_record_or_a_record_without_spec_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = _load("binary-race.json")
            for name, over in [("render", {"render": "v12_million_or_20"}), ("none", {"video_spec": None})]:
                rec = {**base, **over}
                if over.get("video_spec", 1) is None:
                    del rec["video_spec"]
                p = os.path.join(tmp, f"{name}.json")
                json.dump(rec, open(p, "w"))
                with self.subTest(name), self.assertRaises(SpecError):
                    load_record(p)

    def test_PST_38_bad_record_fields_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            spec = _load("binary-race.json")["video_spec"]
            for over in ({"slug": "Bad Slug"}, {"slug": "oneword"}, {"date": "2030-1-1"}):
                with self.subTest(over), self.assertRaises(SpecError):
                    load_record(write_record(tmp, spec, **over))


    def test_PST_38_trailing_newline_non_ascii_digits_and_long_seeds_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            spec = _load("binary-race.json")["video_spec"]
            for over in ({"date": "2030-02-01\n"}, {"date": "2030-02-0\u0661"}, {"slug": "test-case\n"}, {"slug": "test-cas\u0435"}):
                with self.subTest(over), self.assertRaises(SpecError):
                    load_record(write_record(tmp, spec, **over))
            for seed in ("5\n", "\u0665", "1" * 19):
                with self.subTest(seed), self.assertRaises(SpecError):
                    load_record(write_record(tmp, spec, music_license=f"original:careeros_music:{seed}"))
            rec = load_record(write_record(tmp, spec, music_license="original:careeros_music:" + "9" * 18))
            self.assertEqual(rec["seed"], int("9" * 18))

    def test_PST_38_a_whole_number_written_1000_0_is_accepted_like_in_typescript(self):
        spec = {"template": "binary_race", "hook": HOOK, "size": 1000.0}
        self.assertEqual(validate_spec(spec)["size"], 1000)
        self.assertIsInstance(validate_spec({"template": "binary_race", "hook": HOOK, "size": 1000.0})["size"], int)
        with self.assertRaises(SpecError):
            validate_spec({"template": "binary_race", "hook": HOOK, "size": 1000.5})


class Cli(unittest.TestCase):
    def test_PST_38_check_passes_for_each_fixture(self):
        for p in RECORDS:
            with self.subTest(os.path.basename(p)):
                r = run("check", "--record", p, "--every", "10")
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertIn("inside the safe box", r.stdout)

    def test_PST_38_stills_for_each_fixture_are_1080x1920_and_repeatable(self):
        from PIL import Image

        for p in RECORDS:
            with self.subTest(os.path.basename(p)), tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
                for out in (a, b):
                    r = run("stills", "--record", p, "--out", out, "--times", "0,6")
                    self.assertEqual(r.returncode, 0, r.stderr)
                files = sorted(os.listdir(a))
                self.assertEqual(len(files), 2)
                for f in files:
                    self.assertEqual(Image.open(os.path.join(a, f)).size, (1080, 1920))
                    self.assertEqual(open(os.path.join(a, f), "rb").read(), open(os.path.join(b, f), "rb").read())

    def test_PST_38_unknown_template_and_bad_params_exit_1_with_a_clear_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            for spec, text in [({"template": "run_code", "hook": HOOK}, "video_spec.template"),
                               ({"template": "binary_race", "hook": HOOK, "size": 5}, "video_spec.size"),
                               ({"template": "binary_race", "hook": HOOK, "size": 5000, "cmd": "x"}, "unknown key")]:
                with self.subTest(text):
                    r = run("check", "--record", write_record(tmp, spec))
                    self.assertEqual(r.returncode, 1)
                    self.assertIn(text, r.stderr)
                    self.assertNotIn("Traceback", r.stderr)

    def test_PST_38_a_hook_too_wide_for_the_screen_exits_1_not_with_a_traceback(self):
        with tempfile.TemporaryDirectory() as tmp:
            spec = {"template": "binary_race", "hook": [{"text": "W" * 13, "accent": False}], "size": 5000}
            r = run("check", "--record", write_record(tmp, spec), "--every", "30")
            self.assertEqual(r.returncode, 1)
            self.assertNotIn("Traceback", r.stderr)
            self.assertIn("video_spec", r.stderr)

    def test_PST_38_the_extremes_of_each_template_fit_the_screen(self):
        specs = EXTREMES
        with tempfile.TemporaryDirectory() as tmp:
            for spec in specs:
                with self.subTest(json.dumps(spec)[:90]):
                    r = run("check", "--record", write_record(tmp, spec), "--every", "6")
                    self.assertEqual(r.returncode, 0, r.stderr)

    def test_PST_38_render_makes_one_named_mp4_with_the_same_pictures_every_time(self):
        """Slowest test. The H.264 bytes are not identical between runs (x264 threads, as for the per-video
        scripts); the pictures are, within rounding, and the stills are byte-identical (test above)."""
        import numpy as np

        p = os.path.join(FIX, "binary-race.json")
        runs = []
        for _ in range(2):
            with tempfile.TemporaryDirectory() as out:
                r = run("render", "--record", p, "--out", out, "--no-music", "--no-voice")
                self.assertEqual(r.returncode, 0, r.stderr)
                mp4 = [f for f in os.listdir(out) if f.endswith(".mp4") and f.startswith("2030-01-04-")]
                self.assertEqual(mp4, ["2030-01-04-million-or-twenty.mp4"])
                path = os.path.join(out, mp4[0])
                probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                        "stream=width,height:format=duration", "-of", "json", path],
                                       capture_output=True, text=True)
                info = json.loads(probe.stdout)
                self.assertEqual((info["streams"][0]["width"], info["streams"][0]["height"]), (1080, 1920))
                self.assertTrue(20 <= float(info["format"]["duration"]) <= 45)
                raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", path, "-vf", "scale=108:192", "-f",
                                      "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
                runs.append(np.frombuffer(raw, dtype=np.uint8).astype(int))
        self.assertEqual(runs[0].shape, runs[1].shape)
        self.assertLessEqual(np.abs(runs[0] - runs[1]).max(), 12)


class Narration(unittest.TestCase):
    """#375: narrated videos. These tests use a timing without the voice (narrate.fake_timing), so they need
    no Kokoro model; the last one renders with the real voice when the model files are there."""

    def _video(self, spec):
        import narrate
        from video_templates import build

        built = build(validate_spec(spec))
        return built, narrate.apply(built, narrate.fake_timing(built))

    def test_PST_38_every_template_has_one_line_per_scene_and_ends_on_the_end_line(self):
        import narrate

        for p in RECORDS:
            with self.subTest(os.path.basename(p)):
                from video_templates import build

                built = build(load_record(p)["video_spec"])
                lines = narrate.lines_of(built)
                self.assertEqual(len(lines), len(built.scenes) - 1)
                self.assertEqual(lines[-1], narrate.END_LINE)
                self.assertIsNotNone(lines[0], "the hook scene is spoken")

    def test_PST_38_no_template_narrates_a_call_to_action(self):
        """Content pillars §0, video formats §2.7: the end card is the only call to action."""
        from video_templates import build
        for path in RECORDS:
            with self.subTest(os.path.basename(path)):
                text = " ".join(part for line in build(_load(os.path.basename(path))["video_spec"]).lines if line
                                for part in line)
                self.assertNotRegex(text.lower(), r"\b(save|follow|comment|share|subscribe|like) (it|this|us|me|for|below)\b")

    def test_PST_38_plan_fits_pst_09_length_and_keeps_scene_order(self):
        import narrate

        S = [0.0, 3.0, 10.0, 12.0]
        N = narrate.plan(S, [1.0, None, 1.0])
        self.assertAlmostEqual(N[-1], narrate.MIN_TOTAL, delta=0.05)  # short: stretched to the minimum
        self.assertEqual(N, sorted(N))
        with self.assertRaises(ValueError):
            narrate.plan(S, [50.0, None, 1.0])
        N = narrate.plan(S, [10.0, 8.0, 6.0])
        self.assertAlmostEqual(narrate.warp(N[1], S, N), S[1], places=4)
        self.assertAlmostEqual(narrate.warp((N[1] + N[2]) / 2, S, N), (S[1] + S[2]) / 2, places=4)

    def test_PST_38_narrated_frames_fit_the_safe_box_and_captions_touch_nothing(self):
        specs = [load_record(p)["video_spec"] for p in RECORDS] + EXTREMES
        for spec in specs:
            with self.subTest(json.dumps(spec)[:90]):
                _built, video = self._video(spec)
                self.assertTrue(20 <= video.scenes[-1] <= 45, video.scenes[-1])
                n = round(video.scenes[-1] * 30)
                for i in range(0, n, 6):
                    video.frame_fn(i / 30)  # raises on the safe box or on a caption overlap

    def test_PST_38_render_without_the_voice_model_exits_1_with_a_clear_message(self):
        with tempfile.TemporaryDirectory() as out:
            env = {**os.environ, "CAREEROS_TTS_DIR": os.path.join(out, "none")}
            r = subprocess.run([sys.executable, os.path.join(HERE, "render.py"), "render", "--record",
                                os.path.join(FIX, "binary-race.json"), "--out", out], cwd=HERE, capture_output=True,
                               text=True, timeout=600, env=env)
            self.assertEqual(r.returncode, 1)
            self.assertIn("voice error", r.stderr)
            self.assertNotIn("Traceback", r.stderr)
            self.assertFalse(any(f.endswith(".mp4") or f.endswith(".wav") for f in os.listdir(out)))

    def test_PST_38_frame_0_is_the_template_cover(self):
        import numpy as np

        built, video = self._video(load_record(RECORDS[0])["video_spec"])
        a = np.asarray(built.frame_fn(0.0), dtype=int)
        b = np.asarray(video.frame_fn(0.0), dtype=int)
        self.assertEqual(np.abs(a - b).max(), 0)

    @unittest.skipUnless(os.path.exists(os.path.join(os.environ.get("CAREEROS_TTS_DIR", os.path.join(HERE, ".cache", "tts")),
                                                     "kokoro-v1.0.onnx")), "Kokoro model files not here")
    def test_PST_38_render_with_the_voice_makes_one_mp4_with_speech(self):
        with tempfile.TemporaryDirectory() as out:
            r = run("render", "--record", os.path.join(FIX, "binary-race.json"), "--out", out)
            self.assertEqual(r.returncode, 0, r.stderr)
            mp4 = [f for f in os.listdir(out) if f.endswith(".mp4") and f.startswith("2030-01-04-")]
            self.assertEqual(mp4, ["2030-01-04-million-or-twenty.mp4"])
            self.assertTrue(os.path.exists(os.path.join(out, "2030-01-04-million-or-twenty.narration.json")))
            self.assertFalse(any(f.endswith("-voice.wav") for f in os.listdir(out)))


if __name__ == "__main__":
    unittest.main()
