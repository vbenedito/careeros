"""One shared script renders any valid `video_spec` (PST-38). No script is written per video.

Usage (from scripts/video; `--record` is a post record JSON with `video_spec`, `date` and `slug`):
  python3 render.py check  --record posts/2026/2026-12-14-two-sum-sorted.json [--every 1]
  python3 render.py stills --record <record> --out out/ [--times 0,4.5]
  python3 render.py render --record <record> --out out/ [--music-seed N] [--no-music] [--no-voice]
  python3 render.py check  --record <record> --timing out/<stem>.narration.json   # the narrated frames

Since #375 `render` narrates (narrate.py): one spoken line per scene from the spec data, the free Kokoro
voice (careeros_voice.py), word-by-word captions, the music bed under the voice. `--no-voice` renders
the template as before #375. The narration needs the Kokoro model files (scripts/video/README.md).

It validates the spec again (an unknown template or a bad param stops with a clear message and exit 1),
then draws it with the style D kit (`careeros_drill.py`) and the code-made music of P8 (`careeros_music.py`).
`render` writes `<date>-<slug>.mp4` (and `<date>-<slug>.cover.jpg`), the same names as a per-video script.
The music seed is `--music-seed`, else the one in the record's `music_license`
(`original:careeros_music:<seed>`). Output is deterministic: same record, same seed, same frames.
"""
from __future__ import annotations

import argparse
import os
import sys
from functools import lru_cache

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:  # `import render` in worker processes and tests
    sys.path.insert(0, HERE)

from video_spec import SpecError, load_record  # noqa: E402  (no Pillow needed to validate)

ENV_RECORD = "CAREEROS_VIDEO_RECORD"  # worker processes find the record here (also under `spawn`)
ENV_TIMING = "CAREEROS_VIDEO_TIMING"  # and the narration timing JSON (narrate.py), when narrated
STYLE = "drill"


@lru_cache(maxsize=2)
def _built(path: str):
    from video_templates import build

    rec = load_record(path)
    return rec, build(rec["video_spec"])


def _video(path: str):
    """The template, or the narrated video when a timing JSON is set (#375)."""
    built = _built(path)[1]
    timing = os.environ.get(ENV_TIMING)
    if not timing:
        return built
    import narrate

    return narrate.load(built, timing)


def frame_fn(style: str = STYLE):
    """Entry point `careeros_video.render_video` calls in each worker process."""
    return _video(os.environ[ENV_RECORD]).frame_fn


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("cmd", choices=["check", "stills", "render"])
    ap.add_argument("--record", required=True, help="post record JSON with a video_spec")
    ap.add_argument("--out", default="out")
    ap.add_argument("--times", default="", help="stills: seconds, comma separated")
    ap.add_argument("--every", type=int, default=1, help="check: look at every Nth frame (default all)")
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--music-seed", type=int, default=None, help="seed of the code-made music bed")
    ap.add_argument("--no-music", action="store_true", help="no music bed (the voice stays, if any)")
    ap.add_argument("--no-voice", action="store_true", help="render: no narration (the video before #375)")
    ap.add_argument("--timing", default="", help="check/stills: a narration JSON from an earlier render")
    a = ap.parse_args(argv)
    try:
        path = os.path.abspath(a.record)
        os.environ[ENV_RECORD] = path
        rec, built = _built(path)
        import careeros_drill as d
        import careeros_video as cv

        os.environ.pop(ENV_TIMING, None)
        if a.cmd != "render" and a.timing:
            os.environ[ENV_TIMING] = os.path.abspath(a.timing)
            built = _video(path)
        f = built.frame_fn
        if a.cmd == "check":
            print(f"{rec['stem']}: template {rec['video_spec']['template']}, {built.scenes[-1]:.1f} s")
            print("\n".join(_check(d, cv, built, a.every)))
        elif a.cmd == "stills":
            os.makedirs(a.out, exist_ok=True)
            times = [float(x) for x in a.times.split(",")] if a.times else built.times
            for t in times:
                p = os.path.join(a.out, f"{rec['stem']}-{t:05.2f}.png")
                f(t).save(p)
                print(p)
        else:
            seed = None if a.no_music else (a.music_seed if a.music_seed is not None else
                                            rec["seed"] if rec["seed"] is not None else 1)
            if a.no_voice:
                print(cv.render_video("render", STYLE, built.scenes, a.out, rec["stem"], seed, a.jobs, cover_t=0.0))
            else:
                import narrate

                os.makedirs(a.out, exist_ok=True)
                timing = os.path.join(a.out, f"{rec['stem']}.narration.json")
                wav = os.path.join(a.out, f"{rec['stem']}-voice.wav")
                import careeros_voice

                try:
                    try:
                        narrate.make(built, timing, wav, seed)
                    except ValueError as e:  # too long for PST-09
                        raise SpecError(f"video_spec: {e}") from e
                    except careeros_voice.VoiceUnavailable as e:
                        print(f"voice error: {e}", file=sys.stderr)
                        return 1
                    os.environ[ENV_TIMING] = timing
                    video = _video(path)
                    print(cv.render_video("render", STYLE, video.scenes, a.out, rec["stem"], seed, a.jobs,
                                          cover_t=0.0, audio=wav))
                finally:
                    if os.path.exists(wav):
                        os.remove(wav)
    except SpecError as e:
        print(f"video_spec error: {e}", file=sys.stderr)
        return 1
    except AssertionError as e:  # a drawing check (hook size, safe box) failed for this content
        print(f"video_spec does not fit the screen: {e}", file=sys.stderr)
        return 1
    return 0


def _check(d, cv, built, every: int) -> list[str]:
    """Same checks as a per-video `check` (contrast, hook, thumbnail, safe box), on every Nth frame."""
    import careeros_bold as b

    report = []
    for name, (v, need) in d.contrast_pairs().items():
        report.append(f"{name}: {v:.2f}:1 (needs {need})")
        if v < need:
            raise SystemExit(f"contrast check failed: {name}")
    b.check_hook(built.hook, built.hook_px)
    report.append(f"hook: {built.hook_px} px, {len(built.hook)} lines")
    report.append(f"thumbnail: hook cap height {b.check_thumbnail(built.hook_px):.1f} px at 200 px wide (needs 15)")
    n = round(built.scenes[-1] * cv.FPS)
    frames = range(0, n, max(1, every))
    for i in frames:
        built.frame_fn(i / cv.FPS)
    report.append(f"{len(frames)} of {n} frames inside the safe box")
    return report


if __name__ == "__main__":
    sys.exit(main())
