"""Video 7: "How much did you study this week?" (content pillars section 2, idea 1). Pillar 1, sample week as day tiles, style B (#291, #309).

Usage (from scripts/video):
  python3 v07_how_much.py check                 # contrast pairs, hook, thumbnail, safe box of every frame
  python3 v07_how_much.py stills --out out/     # stills (--times 0,0.45,2,5,9,12,17,21,26,30)
  python3 v07_how_much.py render --out out/     # out/2026-12-07-how-much.mp4 + .cover.jpg, with music

Sample data on every screen (chip), sample week from voice.md / video-formats.md 2.5. No percentages, no hour targets.
Our belief is said as a belief ("We think ..."). Frame 0 is the cover: the seven days are there, their times still hidden.
"""
from __future__ import annotations

import argparse
import os
import sys

import careeros_bold as b
import careeros_video as cv
from careeros_video import C, FPS, Frame, clamp01, ease_in_out, ease_out_back, font, pulse, render_video
from PIL import Image, ImageDraw

STEM = "2026-12-07-how-much"
END = 31.5
# Screens: hook, not how much you think, how much you counted, sample week, we think, sites you choose, no timer, end.
S = [0.0, 4.0, 7.5, 10.5, 14.5, 19.0, 23.5, 28.0, END]

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
MINUTES = [20, 30, 25, 115, 20, 130, 60]  # sample week, video-formats.md 2.5: 6h 40m
assert sum(MINUTES) == 400 and MINUTES[3] + MINUTES[5] == 245, "sample week must add up (6h 40m; Thu + Sat 4h 05m)"

HOOK_PX = 116
HOOK = [[("How much", False)], [("did you study", False)], [("this week?", True)]]
BODY_PX = 96
LOGO = os.environ.get("CAREEROS_MARK", cv.MARK_DARK)
STYLES = {"bold": None}

GRID = b.TileGrid(DAYS, [cv.fmt_minutes(m) for m in MINUTES], cols=4, tw=186, th=170, gap=20, y0=950, x0=88,
                  label_px=44, value_px=38)


def ramp(t: float, start: float, dur: float = 0.35) -> float:
    return ease_in_out((t - start) / dur)


def tile_states(t: float) -> list[b.TileState]:
    """Cover: seven days, times hidden (the cover asks, the video answers). Times appear on screen 3, all tiles
    light with the total on screen 4, and tiles leave before the end screen."""
    alpha = 1 - ramp(t, S[7] - 0.3, 0.4)
    shown = ramp(t, S[2] + 0.2)
    total = ramp(t, S[3] + 0.2) * (1 - ramp(t, S[4] - 0.1, 0.3))
    states = []
    for i in range(7):
        lift = b.ripple(t, 0.05, i, height=18)  # first second: a wave from the final state
        scale = 1.0 + 0.02 * pulse(t, S[3] + 0.2, 0.5)
        glow = 0.35 * pulse(t, 0.3, 0.8) * (1 if i == 0 else 0) + 0.3 * pulse(t, S[3] + 0.2, 0.7)
        states.append(b.TileState(lit=clamp01(total), lift=lift, scale=scale, glow=glow, alpha=alpha, value_alpha=shown))
    return states


def texts(fr: Frame):
    t = fr.t
    y = 350
    b.draw_hook(fr, HOOK, HOOK_PX, y, t_in=0.0, t_out=S[1])  # complete at frame 0
    # P10 line: what it does, from 0.6 s
    if 0.6 <= t < S[1]:
        b.draw_hook(fr, [[("Study time, counted.", False)]], 64, 800, t_in=0.6, t_out=S[1], weight=600, in_dur=0.35)
    body = [
        (S[1], S[2], [[("Not how much", False)], [("you think.", True)]]),
        (S[2], S[3], [[("How much", False)], [("you counted.", True)]]),
        (S[3], S[4], [[("A sample week:", False)], [("6h 40m", True)]]),
        (S[4], S[5], [[("We think a count", False)], [("beats a guess.", True)]]),
        (S[5], S[6], [[("CareerOS counts on", False)], [("sites you choose.", True)]]),
        (S[6], S[7], [[("No timer to start.", True)], [("Study as usual.", False)]]),
    ]
    for t0, t1, lines in body:
        if t0 - 0.05 <= t <= t1:
            size = b.fit_size(lines, BODY_PX)
            b.draw_hook(fr, lines, size, y + 60, t_in=t0, t_out=t1, weight=800, in_dur=0.35)


def end_screen(fr: Frame):
    """Free Chrome extension. / mark above CareerOS / Link in profile, on a card panel (video-formats.md 1.3)."""
    t = fr.t
    t0 = S[7]
    if t < t0 - 0.05:
        return
    a = ramp(t, t0, 0.4)
    cx = 490
    panel = (80, 560, 900, 1120)  # 40 px padding around the 740 px line
    layer = Image.new("RGBA", (cv.W, cv.H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle(panel, radius=40, fill=C["card"] + (int(245 * a),), outline=C["border"] + (int(255 * a),), width=3)
    f64, f88, f44 = font(64, 700), font(88, 700), font(44, 600)
    d.text((cx, 660), "Free Chrome extension.", font=f64, fill=C["fg"] + (int(255 * a),), anchor="mm")
    d.text((cx, 980), "CareerOS", font=f88, fill=C["primary"] + (int(255 * a),), anchor="mm")
    d.text((cx, 1065), "Link in profile", font=f44, fill=C["muted"] + (int(255 * a),), anchor="mm")
    fr.img.paste(layer, (0, 0), layer)
    for label, txt, f, yy in (("end:line", "Free Chrome extension.", f64, 660), ("end:name", "CareerOS", f88, 980),
                              ("end:link", "Link in profile", f44, 1065)):
        bb = f.getbbox(txt, anchor="mm")
        fr.readable(label, (cx + bb[0], yy + bb[1], cx + bb[2], yy + bb[3]))
    p = (t - (t0 + 0.15)) / 0.5
    if p > 0:
        cv.draw_logo(fr, LOGO, cx, 815, 160, clamp01(p * 2.5), 0.6 + 0.4 * ease_out_back(p, 1.8))


def frame_fn(style_name: str = "bold"):
    def frame(t: float, check: bool = True):
        fr = Frame(b.background(t), t)
        if t < S[7]:
            b.draw_label_chip(fr, "Sample data", alpha=1 - ramp(t, S[7] - 0.3, 0.3))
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
    for name, v in {"primary on card (end name)": cv.contrast(C["primary"], C["card"]),
                    "fg on card (end line)": cv.contrast(C["fg"], C["card"])}.items():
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
    ap.add_argument("--music-seed", type=int, default=7, help="seed of the code-made music bed")
    ap.add_argument("--no-music", action="store_true", help="silent audio track instead")
    a = ap.parse_args()
    if a.cmd != "check":
        os.makedirs(a.out, exist_ok=True)
    f = frame_fn(a.style)
    if a.cmd == "stills":
        times = [float(x) for x in a.times.split(",")] if a.times else [0.0, 0.45, 2.0, 5.0, 9.0, 12.0, 17.0, 21.0, 26.0, 30.0]
        for t in times:
            p = os.path.join(a.out, f"v07-{t:05.2f}.png")
            f(t).save(p)
            print(p)
    elif a.cmd == "check":
        print("\n".join(run_checks(f)))
    else:
        print(render_video(__name__ if __name__ != "__main__" else "v07_how_much", a.style, S, a.out, STEM,
                           None if a.no_music else a.music_seed, a.jobs, cover_t=0.0))


if __name__ == "__main__":
    sys.exit(main())
