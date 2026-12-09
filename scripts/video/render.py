"""One shared script renders any valid `video_spec` (PST-38). No script is written per video.

Usage (from scripts/video; `--record` is a post record JSON with `video_spec`, `date` and `slug`):
  python3 render.py check  --record posts/2026/2026-12-14-two-sum-sorted.json [--every 1]
  python3 render.py stills --record <record> --out out/ [--times 0,4.5]
  python3 render.py render --record <record> --out out/ [--music-seed N] [--no-music]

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
STYLE = "drill"


@lru_cache(maxsize=2)
def _built(path: str):
    from video_templates import build

    rec = load_record(path)
    return rec, build(rec["video_spec"])


def frame_fn(style: str = STYLE):
    """Entry point `careeros_video.render_video` calls in each worker process."""
    return _built(os.environ[ENV_RECORD])[1].frame_fn


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("cmd", choices=["check", "stills", "render"])
    ap.add_argument("--record", required=True, help="post record JSON with a video_spec")
    ap.add_argument("--out", default="out")
    ap.add_argument("--times", default="", help="stills: seconds, comma separated")
    ap.add_argument("--every", type=int, default=1, help="check: look at every Nth frame (default all)")
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--music-seed", type=int, default=None, help="seed of the code-made music bed")
    ap.add_argument("--no-music", action="store_true", help="silent audio track instead")
    a = ap.parse_args(argv)
    try:
        path = os.path.abspath(a.record)
        os.environ[ENV_RECORD] = path
        rec, built = _built(path)
        import careeros_drill as d
        import careeros_video as cv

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
            print(cv.render_video("render", STYLE, built.scenes, a.out, rec["stem"], seed, a.jobs, cover_t=0.0))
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
