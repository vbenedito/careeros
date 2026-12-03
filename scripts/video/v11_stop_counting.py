"""Video 11: "When does it stop counting?" (content pillars section 4, idea 7). Pillar 3, list as tiles, style B (#291).

Usage (from scripts/video):
  python3 v11_stop_counting.py check                 # contrast pairs, hook, thumbnail, safe box of every frame
  python3 v11_stop_counting.py stills --out out/     # stills (--times 0,0.45,2,5,9,12,16,19,23,27)
  python3 v11_stop_counting.py render --out out/     # out/2026-12-11-stop-counting.mp4 + .cover.jpg, with music

Product rules, not sample numbers, so no "Sample data" chip. Facts from brand-profile.md section 6 only: it pauses
after 60 seconds without keyboard or mouse input; it keeps counting while the study tab plays sound, for up to
15 minutes without input. It measures active time, not focus (voice.md, idle rules). Frame 0 is the cover.
"""
from __future__ import annotations

import argparse
import os
import sys

import careeros_bold as b
import careeros_video as cv
from careeros_video import C, FPS, Frame, clamp01, ease_in_out, ease_out_back, font, pulse, render_video
from PIL import Image, ImageDraw

STEM = "2026-12-11-stop-counting"
END = 28.5
# Screens: hook, 60 seconds, pauses, sound, keeps counting, 15 minutes, time not focus, end (video-formats.md 1.1).
S = [0.0, 4.0, 7.5, 10.5, 15.0, 18.0, 21.5, 25.0, END]

LABELS = ["60 seconds, no input", "Sound in a study tab", "No input, sound on"]
VALUES = ["Count pauses", "Keeps counting", "Up to 15 minutes"]
# tile k lights on these screens (start index into S) and shows its value from then on
LIGHT = [(1, 3), (4, 5), (5, 6)]  # (first screen, screen after the last) per tile

HOOK_PX = 116
HOOK = [[("When does", False)], [("it stop", False)], [("counting?", True)]]
BODY_PX = 96
LOGO = os.environ.get("CAREEROS_MARK", cv.MARK_DARK)
STYLES = {"bold": None}

GRID = b.TileGrid(LABELS, VALUES, cols=1, tw=790, th=150, gap=14, y0=915, x0=95, label_px=40, value_px=48, layout="stack")


def ramp(t: float, start: float, dur: float = 0.35) -> float:
    return ease_in_out((t - start) / dur)


def tile_states(t: float) -> list[b.TileState]:
    alpha = 1 - ramp(t, S[7] - 0.3, 0.4)  # tiles leave before the end screen
    states = []
    for k, (s0, s1) in enumerate(LIGHT):
        start = S[s0] + 0.2
        shown = ramp(t, start)
        on = shown * (1 - ramp(t, S[s1] - 0.1, 0.3))
        lift = b.ripple(t, 0.05, k, height=18)
        scale = 1.0 + 0.02 * pulse(t, start, 0.5)
        glow = 0.3 * pulse(t, start, 0.7)
        if k == 0 and t < S[1] + 0.2:  # cover: tile 1 glows but stays dark
            glow = max(glow, (0.45 + 0.25 * pulse(t, 0.3, 0.8)) * (1 - ramp(t, S[1] - 0.1, 0.3)))
        states.append(b.TileState(lit=clamp01(on), lift=lift, scale=scale, glow=glow, alpha=alpha, value_alpha=shown))
    return states


def texts(fr: Frame):
    t = fr.t
    y = 350
    b.draw_hook(fr, HOOK, HOOK_PX, y, t_in=0.0, t_out=S[1])  # complete at frame 0
    if 0.8 <= t < S[1]:  # P10 line: what it is, from 0.8 s
        b.draw_hook(fr, [[("A study time tracker.", False)]], 64, 800, t_in=0.8, t_out=S[1], weight=600, in_dur=0.35)
    body = [
        (S[1], S[2], [[("60 seconds with", False)], [("no input:", True)]]),
        (S[2], S[3], [[("The count", False)], [("pauses.", True)]]),
        (S[3], S[4], [[("Sound plays in", False)], [("a study tab?", True)]]),
        (S[4], S[5], [[("It keeps", False)], [("counting.", True)]]),
        (S[5], S[6], [[("Up to", False), ("15 minutes", True)], [("without input.", False)]]),
        (S[6], S[7], [[("It measures time,", False)], [("not focus.", True)]]),
    ]
    for t0, t1, lines in body:
        if t0 - 0.05 <= t <= t1:
            b.draw_hook(fr, lines, b.fit_size(lines, BODY_PX), y + 60, t_in=t0, t_out=t1, weight=800, in_dur=0.35)


def end_screen(fr: Frame):
    """Free Chrome extension. / mark above CareerOS / Link in profile, on a card panel (video-formats.md 1.3)."""
    t = fr.t
    t0 = S[7]
    if t < t0 - 0.05:
        return
    a = ramp(t, t0, 0.4)
    cx = 490
    panel = (80, 560, 900, 1120)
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
    ap.add_argument("--music-seed", type=int, default=11, help="seed of the code-made music bed")
    ap.add_argument("--no-music", action="store_true", help="silent audio track instead")
    a = ap.parse_args()
    if a.cmd != "check":
        os.makedirs(a.out, exist_ok=True)
    f = frame_fn(a.style)
    if a.cmd == "stills":
        times = [float(x) for x in a.times.split(",")] if a.times else [0.0, 0.45, 2.0, 5.5, 9.0, 12.5, 16.5, 19.5, 23.0, 27.0]
        for t in times:
            p = os.path.join(a.out, f"v11-{t:05.2f}.png")
            f(t).save(p)
            print(p)
    elif a.cmd == "check":
        print("\n".join(run_checks(f)))
    else:
        print(render_video(__name__ if __name__ != "__main__" else "v11_stop_counting", a.style, S, a.out, STEM,
                           None if a.no_music else a.music_seed, a.jobs, cover_t=0.0))


if __name__ == "__main__":
    sys.exit(main())
