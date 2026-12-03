"""Video 8: "Does a study tracker watch all you do?" (content pillars section 4, idea 1). Pillar 3, list as tiles, style B (#291, #309).

Usage (from scripts/video):
  python3 v08_what_it_stores.py check                 # contrast pairs, hook, thumbnail, safe box of every frame
  python3 v08_what_it_stores.py stills --out out/     # stills (--times 0,0.45,2,6,10,13,16,19,23,28,32)
  python3 v08_what_it_stores.py render --out out/     # out/2026-12-08-what-it-stores.mp4 + .cover.jpg, with music

What CareerOS stores about your study time (the positive list; video 4 listed what it never stores). Facts from
brand-profile.md section 6 only: it counts only on sites you choose; it stores the site name and the start and end
times; the problem name only if you turn on Track coding problems (off by default).
No numbers, so no "Sample data" chip. Frame 0 is the cover.
"""
from __future__ import annotations

import argparse
import os
import sys

import careeros_bold as b
import careeros_video as cv
from careeros_video import C, FPS, Frame, clamp01, ease_in_out, ease_out_back, font, pulse, render_video
from PIL import Image, ImageDraw

STEM = "2026-12-08-what-it-stores"
END = 38.5
# Screens: hook, what it is, site name, start time, end time, option off, option on, measures time, end.
S = [0.0, 4.0, 9.0, 12.5, 16.0, 19.5, 24.0, 29.0, 34.5, END]

ITEMS = ["Site name", "Start time", "End time", "Problem name"]
VALUES = ["Stored", "Stored", "Stored", "Optional"]

HOOK_PX = 116
HOOK = [[("Does a study", False)], [("tracker watch", False)], [("all you do?", True)]]
BODY_PX = 96
LOGO = os.environ.get("CAREEROS_MARK", cv.MARK_DARK)
STYLES = {"bold": None}

GRID = b.TileGrid(ITEMS, VALUES, cols=1, tw=790, th=102, gap=22, y0=915, x0=95,
                  label_px=48, value_px=44, layout="row")


def ramp(t: float, start: float, dur: float = 0.35) -> float:
    return ease_in_out((t - start) / dur)


def tile_states(t: float) -> list[b.TileState]:
    """Tiles 1 to 3 light on screens 3 to 5, tile 4 on screen 7 ("Optional"); on the cover row 1 only glows."""
    alpha = 1 - ramp(t, S[8] - 0.3, 0.4)  # tiles leave before the end screen
    starts = [S[2], S[3], S[4], S[6]]
    ends = [S[9], S[9], S[9], S[7]]
    states = []
    for k in range(4):
        start = starts[k] + 0.2
        on = ramp(t, start)
        if k == 3:
            on *= 1 - ramp(t, S[7] - 0.1, 0.3)  # the option lights only while it is explained
        lift = b.ripple(t, 0.05, k, height=18)  # first second: a wave from the final state
        scale = 1.0 + 0.02 * pulse(t, start, 0.5)
        glow = 0.3 * pulse(t, start, 0.7)
        if k == 0 and t < S[2] + 0.2:  # cover: row 1 glows but stays dark, so blue is only in the hook block
            glow = max(glow, (0.45 + 0.25 * pulse(t, 0.3, 0.8)) * (1 - ramp(t, S[1] - 0.1, 0.3)))
        states.append(b.TileState(lit=clamp01(on), lift=lift, scale=scale, glow=glow, alpha=alpha,
                                  value_alpha=1.0 if k == 3 and t >= S[5] else clamp01(on if k != 3 else 0)))
    return states


def texts(fr: Frame):
    t = fr.t
    y = 350
    b.draw_hook(fr, HOOK, HOOK_PX, y, t_in=0.0, t_out=S[1])  # complete at frame 0
    # P10 line: what it is, from 0.6 s
    if 0.6 <= t < S[1]:
        b.draw_hook(fr, [[("CareerOS counts time.", False)]], 64, 800, t_in=0.6, t_out=S[1], weight=600, in_dur=0.35)
    body = [
        (S[1], S[2], [[("It counts only the", False)], [("sites you choose.", True)]]),
        (S[2], S[3], [[("It stores", False)], [("the site name.", True)]]),
        (S[3], S[4], [[("It stores", False)], [("the start time.", True)]]),
        (S[4], S[5], [[("It stores", False)], [("the end time.", True)]]),
        (S[5], S[6], [[("Track coding problems", False)], [("is off by default.", True)]]),
        (S[6], S[7], [[("Turn it on: it adds", False)], [("the problem name.", True)]]),
        (S[7], S[8], [[("It measures time.", True)], [("Not focus or learning.", False)]]),
    ]
    for t0, t1, lines in body:
        if t0 - 0.05 <= t <= t1:
            yy = y + 60
            b.draw_hook(fr, lines, b.fit_size(lines, BODY_PX), yy, t_in=t0, t_out=t1, weight=800, in_dur=0.35)


def end_screen(fr: Frame):
    """Free Chrome extension. / mark above CareerOS / Link in profile, on a card panel (video-formats.md 1.3)."""
    t = fr.t
    t0 = S[8]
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
    ap.add_argument("--music-seed", type=int, default=8, help="seed of the code-made music bed")
    ap.add_argument("--no-music", action="store_true", help="silent audio track instead")
    a = ap.parse_args()
    if a.cmd != "check":
        os.makedirs(a.out, exist_ok=True)
    f = frame_fn(a.style)
    if a.cmd == "stills":
        times = [float(x) for x in a.times.split(",")] if a.times else [0.0, 0.45, 2.0, 6.0, 10.5, 14.0, 17.5, 21.0, 26.0, 31.0, 36.0]
        for t in times:
            p = os.path.join(a.out, f"v08-{t:05.2f}.png")
            f(t).save(p)
            print(p)
    elif a.cmd == "check":
        print("\n".join(run_checks(f)))
    else:
        print(render_video(__name__ if __name__ != "__main__" else "v08_what_it_stores", a.style, S, a.out, STEM,
                           None if a.no_music else a.music_seed, a.jobs, cover_t=0.0))


if __name__ == "__main__":
    sys.exit(main())
