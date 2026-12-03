"""Video 5: "Some weeks are small." (content pillars section 3, idea 1). Pillar 2, week of seven day tiles, style B (#291, #309).

Usage (from scripts/video):
  python3 v05_small_weeks.py check                 # contrast pairs, hook, thumbnail, safe box of every frame
  python3 v05_small_weeks.py stills --out out/     # stills (--times 0,0.45,2,6,10,14,19,23,27)
  python3 v05_small_weeks.py render --out out/     # out/2026-12-05-small-weeks.mp4 + .cover.jpg, with music

Pillar 2: no feature, no number, so no "Sample data" chip. It ends with the name only (video-formats.md 1.3).
The lit day tiles are a picture of a small week, not data. Frame 0 is the cover.
"""
from __future__ import annotations

import argparse
import os
import sys

import careeros_bold as b
import careeros_video as cv
from careeros_video import C, FPS, Frame, clamp01, ease_in_out, ease_out_back, font, pulse, render_video
from PIL import Image, ImageDraw

STEM = "2026-12-05-small-weeks"
END = 29.0
# Screens: hook, work ran long, still counts, tells you something, we think, plan next, end (timing rule, video-formats.md 1.1).
S = [0.0, 4.0, 8.0, 12.0, 16.5, 21.0, 25.5, END]

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
LIT = {1, 5}  # a small week: two days lit (a picture, no numbers)

HOOK_PX = 116
HOOK = [[("Some weeks", False)], [("are", False)], [("small.", True)]]
BODY_PX = 96
LOGO = os.environ.get("CAREEROS_MARK", cv.MARK_DARK)
STYLES = {"bold": None}

GRID = b.TileGrid(DAYS, ["counted" if i in LIT else "" for i in range(7)], cols=4, tw=186, th=170, gap=20, y0=900, x0=95,
                  label_px=44, value_px=32)


def ramp(t: float, start: float, dur: float = 0.35) -> float:
    return ease_in_out((t - start) / dur)


def tile_states(t: float) -> list[b.TileState]:
    alpha = 1 - ramp(t, S[6] - 0.3, 0.4)  # tiles leave before the end screen
    states = []
    for i in range(7):
        lift = b.ripple(t, 0.05, i, height=18)  # first second: a wave from the final state
        glow = 0.0
        scale = 1.0
        if i in LIT:
            glow = 0.3 * pulse(t, 0.3, 0.8) + 0.3 * pulse(t, S[2] + 0.3, 0.8)
            scale += 0.02 * pulse(t, S[2] + 0.3, 0.5)
        states.append(b.TileState(lit=1.0 if i in LIT else 0.0, lift=lift, scale=scale, glow=glow, alpha=alpha))
    return states


def texts(fr: Frame):
    t = fr.t
    y = 350
    b.draw_hook(fr, HOOK, HOOK_PX, y, t_in=0.0, t_out=S[1])  # complete at frame 0
    body = [
        (S[1], S[2], [[("Work ran long.", False)], [("Life got busy.", True)]]),
        (S[2], S[3], [[("A small week", False)], [("still counts.", True)]]),
        (S[3], S[4], [[("Measured, it still", False)], [("tells you something.", True)]]),
        (S[4], S[5], [[("We think steady", False)], [("weeks add up.", True)]]),
        (S[5], S[6], [[("Plan the next week", False)], [("from what happened.", True)]]),
    ]
    for t0, t1, lines in body:
        if t0 - 0.05 <= t <= t1:
            size = b.fit_size(lines, BODY_PX)
            b.draw_hook(fr, lines, size, y + 60, t_in=t0, t_out=t1, weight=800, in_dur=0.35)


def end_screen(fr: Frame):
    """Pillar 2: the mark above the name, nothing else (video-formats.md 1.3), on a card panel."""
    t = fr.t
    t0 = S[6]
    if t < t0 - 0.05:
        return
    a = ramp(t, t0, 0.4)
    cx = 490
    panel = (80, 640, 900, 1090)
    layer = Image.new("RGBA", (cv.W, cv.H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle(panel, radius=40, fill=C["card"] + (int(245 * a),), outline=C["border"] + (int(255 * a),), width=3)
    f88 = font(88, 700)
    d.text((cx, 985), "CareerOS", font=f88, fill=C["primary"] + (int(255 * a),), anchor="mm")
    fr.img.paste(layer, (0, 0), layer)
    bb = f88.getbbox("CareerOS", anchor="mm")
    fr.readable("end:name", (cx + bb[0], 985 + bb[1], cx + bb[2], 985 + bb[3]))
    p = (t - (t0 + 0.15)) / 0.5
    if p > 0:
        cv.draw_logo(fr, LOGO, cx, 820, 160, clamp01(p * 2.5), 0.6 + 0.4 * ease_out_back(p, 1.8))


def frame_fn(style_name: str = "bold"):
    def frame(t: float, check: bool = True):
        fr = Frame(b.background(t), t)
        GRID.draw(fr, tile_states(t))
        texts(fr)
        end_screen(fr)
        if check:
            fr.check_safe()
        return fr.img
    return frame


def run_checks(f) -> list[str]:
    report = []
    for name, (v, need) in b.contrast_pairs().items():
        report.append(f"{name}: {v:.2f}:1 (needs {need})")
        if v < need:
            raise SystemExit(f"contrast check failed: {name}")
    for name, v in {"primary on card (end name)": cv.contrast(C["primary"], C["card"])}.items():
        report.append(f"{name}: {v:.2f}:1 (needs 4.5)")
        if v < 4.5:
            raise SystemExit(f"contrast check failed: {name}")
    b.check_hook(HOOK, HOOK_PX)
    report.append(f"hook: {HOOK_PX} px, {len(HOOK)} lines, 13 characters a line at most")
    report.append(f"thumbnail: hook cap height {b.check_thumbnail(HOOK_PX):.1f} px at 200 px wide (needs 15)")
    n = round(END * FPS)
    for i in range(n):
        f(i / FPS)
    report.append(f"{n} frames inside the safe box")
    return report


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["stills", "check", "render"])
    ap.add_argument("--style", default="bold", choices=list(STYLES))
    ap.add_argument("--out", default="out")
    ap.add_argument("--times", default="")
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--music-seed", type=int, default=5, help="seed of the code-made music bed")
    ap.add_argument("--no-music", action="store_true", help="silent audio track instead")
    a = ap.parse_args()
    if a.cmd != "check":
        os.makedirs(a.out, exist_ok=True)
    f = frame_fn(a.style)
    if a.cmd == "stills":
        times = [float(x) for x in a.times.split(",")] if a.times else [0.0, 0.45, 2.0, 6.0, 10.0, 14.0, 19.0, 23.0, 27.0]
        for t in times:
            p = os.path.join(a.out, f"v05-{t:05.2f}.png")
            f(t).save(p)
            print(p)
    elif a.cmd == "check":
        print("\n".join(run_checks(f)))
    else:
        print(render_video(__name__ if __name__ != "__main__" else "v05_small_weeks", a.style, S, a.out, STEM,
                           None if a.no_music else a.music_seed, a.jobs, cover_t=0.0))


if __name__ == "__main__":
    sys.exit(main())
