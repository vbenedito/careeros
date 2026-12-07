"""Video 12: "1,000,000 checks or only 20?" (pillar A "Spot the pattern", race format, style D).

A loop and a binary search look for one number in a sorted list of 1,000,000 numbers. The loop checks
one by one (worst case 1,000,000 checks); binary search halves the range each step and needs at most
20 checks, because 2^20 = 1,048,576 >= 1,000,000. The halving shown is exact (ceil of each half).

Usage (from scripts/video):
  python3 v12_million_or_20.py check
  python3 v12_million_or_20.py stills --out out/
  python3 v12_million_or_20.py render --out out/
"""
from __future__ import annotations

import math
import sys

import careeros_drill as d
from careeros_video import C, Frame, clamp01, ease_out_back, mix, pulse

STEM = "2026-12-08-million-or-20"
N = 1_000_000
STEPS = 20
END = 23.0
S = [0.0, 3.0, 10.5, 14.0, 19.0, END]  # hook, race, result, rule, end

HOOK_PX = 120
HOOK = [[("1,000,000", False)], [("checks or", False)], [("only", False), ("20?", True)]]

RACE0 = S[1] + 0.4  # both start
LOOP_DONE = S[2] - 0.6  # the loop reaches 1,000,000 just before the result screen
BIN_STEP = 0.2  # seconds per binary search step
BIN_DONE = RACE0 + STEPS * BIN_STEP


def ranges() -> list[int]:
    """Range size after each binary search step (worst case: keep the bigger half)."""
    out = [N]
    r = N
    while r > 1:
        r = math.ceil((r - 1) / 2)  # mid is checked, the bigger side stays
        out.append(max(r, 1))
    return out


R = ranges()
assert len(R) - 1 <= STEPS, len(R)
assert 2 ** STEPS >= N


def loop_value(t: float) -> int:
    p = clamp01((t - RACE0) / (LOOP_DONE - RACE0))
    return int(round(N * p))


def bin_steps(t: float) -> int:
    return min(STEPS, max(0, int((t - RACE0) / BIN_STEP) + (1 if t >= RACE0 else 0)))


def panel(fr: Frame, y0: float, y1: float, title: str, a: float):
    d.rrect(fr, (80, y0, 900, y1), fill=C["card"], outline=C["border"], width=3, radius=32, alpha=a * 0.94)
    d.text(fr, title, 120, y0 + 62, 48, 700, C["muted"], "lm", a, label=f"panel:{title}")


def race(fr: Frame):
    t = fr.t
    a = d.window(t, S[1], S[2])
    if a <= 0:
        return
    # Loop panel
    panel(fr, 330, 720, "Loop, one by one", a)
    v = loop_value(t)
    d.counter(fr, v, 490, 500, 120, C["fg"], a)
    d.text(fr, "checks", 490, 600, 44, 600, C["muted"], "mm", a, label="loop:unit")
    p = v / N
    d.rrect(fr, (120, 650, 860, 676), fill=C["border"], radius=13, alpha=a)
    if p > 0:
        d.rrect(fr, (120, 650, 120 + 740 * p, 676), fill=C["muted"], radius=13, alpha=a)
    # Binary search panel
    panel(fr, 770, 1290, "Binary search", a)
    k = bin_steps(t)
    done = t >= BIN_DONE
    col = d.OK if done else C["primary"]
    pop = 1 + 0.12 * pulse(t, BIN_DONE, 0.5)
    d.counter(fr, k, 490, 945, 150 * pop, col, a)
    d.text(fr, "checks", 490, 1050, 44, 600, C["muted"], "mm", a, label="bin:unit")
    r = R[min(k, len(R) - 1)]
    w = 740 * r / N
    d.rrect(fr, (120, 1110, 860, 1146), fill=C["border"], radius=18, alpha=a)
    d.rrect(fr, (120, 1110, 120 + max(w, 10), 1146), fill=col, radius=18, alpha=a)
    msg = "found it" if done else f"left to search: {r:,}"
    d.text(fr, msg, 120, 1210, 44, 600, d.OK if done else C["fg"], "lm", a, use_mono=True, label="bin:range")
    if done:
        d.badge(fr, True, 820, 1210, 72, a, ease_out_back(clamp01((t - BIN_DONE) / 0.35)))


def result(fr: Frame):
    t = fr.t
    a = d.window(t, S[2], S[3])
    if a <= 0:
        return
    d.text(fr, "Same list. Same number.", 80, 400, 60, 700, C["muted"], "lm", a, label="res:same")
    d.rrect(fr, (80, 480, 900, 720), fill=C["card"], outline=C["border"], width=3, radius=32, alpha=a)
    d.text(fr, "Loop", 120, 560, 52, 700, C["muted"], "lm", a, label="res:loop")
    d.counter(fr, N, 860, 640, 104, C["fg"], a, anchor="rm", label="res:loopn")
    pop = ease_out_back(clamp01((t - S[2] - 0.6) / 0.4))
    a2 = a * clamp01((t - S[2] - 0.5) / 0.3)
    d.rrect(fr, (80, 770, 900, 1010), fill=mix(C["card"], C["primary"], 0.18), outline=C["primary"], width=4,
            radius=32, alpha=a2)
    d.text(fr, "Binary search", 120, 850, 52, 700, C["primary"], "lm", a2, label="res:bin")
    d.counter(fr, STEPS, 860, 930, 104 * (0.8 + 0.2 * pop), C["primary"], a2, anchor="rm", label="res:binn")
    d.text(fr, "checks at most", 490, 1100, 52, 600, C["fg"], "mm", a2, label="res:most")


def rule(fr: Frame):
    t = fr.t
    d.caption(fr, [[("Sorted input?", False)], [("Think", False), ("binary search.", True)]], 420, S[3], S[4], 96)
    a = d.window(t, S[3] + 1.6, S[4])
    if a > 0:
        # 1,000,000 -> 500,000 -> 250,000 ... -> 1 : one line per halving, shown as a short list
        rows = [(f"{R[i]:,}", i) for i in (0, 1, 2, 3)] + [("…", None), (f"{R[-1]:,}", len(R) - 1),
                                                         ("found", STEPS)]
        for j, (s, i) in enumerate(rows):
            aj = a * clamp01((t - S[3] - 1.6 - j * 0.25) / 0.25)
            y = 720 + j * 84
            d.text(fr, s, 120, y, 60, 800, d.OK if i == STEPS else C["fg"], "lm", aj, use_mono=True,
                   label=f"rule:{j}")
            if i is not None:
                lab = "start" if i == 0 else f"after check {i}"
                d.text(fr, lab, 860, y, 44, 600, C["muted"], "rm", aj, use_mono=True, label=f"rule:s{j}")
        d.text(fr, "Each check cuts it in half.", 80, 1350, 52, 700, C["primary"], "lm",
               a * clamp01((t - S[3] - 3.2) / 0.3), label="rule:half")


def frame_fn(style_name: str = "drill"):
    def frame(t: float, check: bool = True):
        fr = Frame(d.background(t), t)
        d.hook(fr, HOOK, HOOK_PX, 330, S[1])
        if t < S[1]:
            d.text(fr, "Find 1 number in a", 80, 900, 64, 600, C["fg"], "lm", 1.0, label="sub1")
            d.text(fr, "sorted list of 1,000,000.", 80, 985, 64, 600, C["fg"], "lm", 1.0, label="sub2")
            d.chip(fr, "Interview pattern", y=1120)
        race(fr)
        result(fr)
        rule(fr)
        d.end_card(fr, S[4])
        if check:
            fr.check_safe()
        return fr.img
    return frame


if __name__ == "__main__":
    sys.exit(d.main_cli(__name__ if __name__ != "__main__" else "v12_million_or_20", frame_fn, S, STEM, HOOK,
                        HOOK_PX, 12, [0.0, 0.5, 3.6, 5.0, 7.6, 10.0, 11.5, 15.0, 17.5, 20.5], "v12"))
