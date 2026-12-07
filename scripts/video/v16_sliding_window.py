"""Video 16: "Longest substring, no repeats?" (pillar A "Spot the pattern", visual walk-through, style D).

Sliding window on "abcabcbb" (LeetCode 3): the right edge adds one letter per step; when the letter is
already inside the window, the left edge jumps past its last position. The window states are computed.

Usage (from scripts/video):
  python3 v16_sliding_window.py check
  python3 v16_sliding_window.py stills --out out/
  python3 v16_sliding_window.py render --out out/
"""
from __future__ import annotations

import sys

import careeros_drill as d
from careeros_video import C, Frame, clamp01, ease_in_out, ease_out_back, pulse

STEM = "2026-12-12-sliding-window"
WORD = "abcabcbb"


def walk() -> list[tuple[int, int, int, bool]]:
    """(left, right, best so far, jumped) after each step."""
    last, l, best, out = {}, 0, 0, []
    for r, ch in enumerate(WORD):
        jumped = ch in last and last[ch] >= l
        if jumped:
            l = last[ch] + 1
        last[ch] = r
        best = max(best, r - l + 1)
        out.append((l, r, best, jumped))
    return out


STEPS = walk()
BEST = STEPS[-1][2]
assert BEST == 3
STEP = 1.25
T0 = 2.5
T_ANS = T0 + STEP * len(STEPS) + 0.3
T_RULE = T_ANS + 3.0
END = T_RULE + 4.5 + 3.5
S = [0.0] + [T0 + STEP * i for i in range(len(STEPS))] + [T_ANS, T_RULE, T_RULE + 4.5, END]

HOOK_PX = 116
HOOK = [[("Longest", False)], [("substring,", False)], [("no", False), ("repeats?", True)]]
CELLS = d.Cells(list(WORD), x0=94, y=900, cw=86, ch=110, gap=12, size=56)


def k_at(t: float) -> int:
    k = -1
    for i in range(len(STEPS)):
        if t >= S[1 + i]:
            k = i
    return k


def edges(t: float) -> tuple[float, float]:
    k = k_at(t)
    if k < 0:
        return 0.0, 0.0
    l1, r1 = STEPS[k][0], STEPS[k][1]
    l0, r0 = (STEPS[k - 1][0], STEPS[k - 1][1]) if k > 0 else (0, 0)
    p = ease_in_out(clamp01((t - S[1 + k]) / 0.35))
    return l0 + (l1 - l0) * p, r0 + (r1 - r0) * p


def frame_fn(style_name: str = "drill"):
    def frame(t: float, check: bool = True):
        fr = Frame(d.background(t), t)
        d.hook(fr, HOOK, HOOK_PX, 300, S[1])
        if t < T_RULE + 0.3:
            a = 1.0 if t < T_RULE else 1 - clamp01((t - T_RULE) / 0.3)
            k = k_at(t)
            ans = t >= T_ANS
            states = []
            for i in range(len(WORD)):
                st = d.CellState()
                if ans:
                    st.ok = d.ramp(t, T_ANS, 0.3) if i < BEST else 0.0
                    st.dim = 0.0 if i < BEST else d.ramp(t, T_ANS, 0.3)
                elif k >= 0:
                    l, r = STEPS[k][0], STEPS[k][1]
                    st.hi = 0.85 if l <= i <= r else 0.0
                    st.dim = 0.6 if i > r else 0.0
                    if i == r and STEPS[k][3]:
                        st.lift = 16 * pulse(t, S[1 + k], 0.45)
                states.append(st)
            CELLS.draw(fr, states, a)
            if k >= 0 and not ans:
                le, re = edges(t)
                CELLS.bracket(fr, le, re, a)
                l, r, best, jumped = STEPS[k]
                d.chip(fr, f"Step {k + 1}", alpha=a)
                d.text(fr, f"window: {WORD[l:r + 1]}", 94, 470, 72, 800, C["fg"], "lm", a, use_mono=True, label="win")
                note = f"'{WORD[r]}' repeats: left jumps" if jumped else f"add '{WORD[r]}'"
                d.text(fr, note, 94, 580, 52, 700, d.BAD if jumped else C["muted"], "lm", a, use_mono=True,
                       label="note")
                d.text(fr, f"best = {best}", 94, 1160, 72, 800, C["primary"], "lm", a, use_mono=True, label="best")
            if ans:
                aa = a * d.ramp(t, T_ANS, 0.3)
                d.text(fr, f"answer: {BEST}", 94, 470, 96, 800, d.OK, "lm", aa, use_mono=True, label="ans")
                d.text(fr, f"\"{WORD[:BEST]}\"", 94, 600, 72, 800, C["fg"], "lm", aa, use_mono=True, label="ans:s")
                d.badge(fr, True, 820, 470, 90, aa, ease_out_back(clamp01((t - T_ANS) / 0.35)))
                d.text(fr, f"{len(WORD)} steps. One pass.", 94, 1160, 60, 700, C["fg"], "lm", aa, label="ans:pass")
        d.caption(fr, [[("Repeat inside?", False)], [("Move the", False), ("left edge.", True)]], 420, S[-3], S[-2], 92)
        a = d.window(t, S[-3] + 1.6, S[-2])
        d.text(fr, "Each letter enters and", 80, 830, 60, 700, C["fg"], "lm", a, label="rule:1")
        d.text(fr, "leaves once: O(n).", 80, 915, 60, 800, C["primary"], "lm", a, label="rule:2")
        d.text(fr, "Practice: LeetCode 3", 80, 1080, 52, 700, C["fg"], "lm", a, use_mono=True, label="rule:3")
        d.end_card(fr, S[-2])
        if check:
            fr.check_safe()
        return fr.img
    return frame


if __name__ == "__main__":
    sys.exit(d.main_cli(__name__ if __name__ != "__main__" else "v16_sliding_window", frame_fn, S, STEM, HOOK,
                        HOOK_PX, 16, [0.0, 4.0, 6.6, 8.0, 10.0, 11.4, 13.5, 16.8, 18.5, 22.0], "v16"))
