"""Video 13: "Find the bug in 5 seconds." (pillar B "Can you solve it?", bug hunt, style D).

A binary search with `while lo < hi` and `hi = mid - 1` skips the last candidate: search([3], 3) returns -1.
The fix is one character: `while lo <= hi`. Both versions are run below (assert), so the video shows
what the code really returns.

Usage (from scripts/video):
  python3 v13_find_the_bug.py check
  python3 v13_find_the_bug.py stills --out out/
  python3 v13_find_the_bug.py render --out out/
"""
from __future__ import annotations

import sys

import careeros_drill as d
from careeros_video import C, Frame, clamp01, ease_out_back

STEM = "2026-12-09-find-the-bug"
END = 23.0
S = [0.0, 2.5, 8.3, 12.0, 16.0, 19.5, END]  # hook, countdown, bug, fix, rule, end

HOOK_PX = 112
HOOK = [[("Find the", False), ("bug", True)], [("in 5 seconds.", False)]]

CODE = [
    "def search(nums, target):",
    "    lo, hi = 0, len(nums) - 1",
    "    while lo < hi:",
    "        mid = (lo + hi) // 2",
    "        if nums[mid] == target:",
    "            return mid",
    "        if nums[mid] < target:",
    "            lo = mid + 1",
    "        else:",
    "            hi = mid - 1",
    "    return -1",
]
BUG_LINE = 2
FIXED = "    while lo <= hi:"


def _run(src: list[str], nums, target):
    ns: dict = {}
    exec("\n".join(src), ns)  # our own constant code, to prove what the screen says
    return ns["search"](nums, target)


BUGGY_OUT = _run(CODE, [3], 3)
FIXED_OUT = _run([FIXED if i == BUG_LINE else l for i, l in enumerate(CODE)], [3], 3)
assert BUGGY_OUT == -1 and FIXED_OUT == 0, (BUGGY_OUT, FIXED_OUT)
assert all(_run([FIXED if i == BUG_LINE else l for i, l in enumerate(CODE)], list(range(0, 40, 3)), v) == k
           for k, v in enumerate(range(0, 40, 3)))

CARD = d.CodeCard(CODE, x0=80, y0=590, w=820, size=36, lh=58)
CD0 = S[1] + 0.3  # countdown start


def frame_fn(style_name: str = "drill"):
    def frame(t: float, check: bool = True):
        fr = Frame(d.background(t), t)
        d.hook(fr, HOOK, HOOK_PX, 280, S[1])
        # countdown screen: small title + ring
        if S[1] - 0.05 <= t < S[2]:
            a = d.window(t, S[1], S[2])
            d.text(fr, "5 seconds.", 80, 330, 88, 800, C["fg"], "lm", a, label="cd:title")
            d.text(fr, "Which line?", 80, 450, 64, 700, C["muted"], "lm", a, label="cd:q")
            d.countdown(fr, t, CD0, 5, 790, 410, 88, a)
        # bug / fix / rule headers
        d.caption(fr, [[("Line 3.", True)], [("It skips the last one.", False)]], 300, S[2], S[3], 88)
        d.caption(fr, [[("Fix:", False), ("<=", True)], [("One character.", False)]], 300, S[3], S[4], 96)
        # code card through bug and fix
        if t < S[4] + 0.3:
            a = 1.0 if t < S[4] else 1 - clamp01((t - S[4]) / 0.3)
            if t < S[2]:
                CARD.draw(fr, a)
            elif t < S[3]:
                CARD.draw(fr, a, BUG_LINE, d.ramp(t, S[2], 0.25), d.BAD)
            else:
                CARD.draw(fr, a, BUG_LINE, d.ramp(t, S[3], 0.25), d.OK, override={BUG_LINE: FIXED})
            # test line under the card
            ty = CARD.y0 + CARD.height() + 52
            if S[2] + 0.6 <= t < S[3]:
                ta = a * d.ramp(t, S[2] + 0.6, 0.25)
                d.text(fr, f"search([3], 3)  ->  {BUGGY_OUT}", 100, ty, 44, 700, C["fg"], "lm", ta, use_mono=True,
                       label="test")
                d.badge(fr, False, 860, ty, 60, ta, ease_out_back(clamp01((t - S[2] - 0.6) / 0.35)))
            elif S[3] + 0.6 <= t:
                ta = a * d.ramp(t, S[3] + 0.6, 0.25)
                d.text(fr, f"search([3], 3)  ->  {FIXED_OUT}", 100, ty, 44, 700, C["fg"], "lm", ta, use_mono=True,
                       label="test")
                d.badge(fr, True, 860, ty, 60, ta, ease_out_back(clamp01((t - S[3] - 0.6) / 0.35)))
        # rule
        if S[4] - 0.05 <= t < S[5]:
            d.caption(fr, [[("hi = mid - 1", True)], [("needs", False)], [("lo <= hi", True)]], 420, S[4], S[5], 110)
            a = d.window(t, S[4] + 1.2, S[5])
            d.text(fr, "Otherwise the last", 80, 1020, 64, 700, C["fg"], "lm", a, label="rule:1")
            d.text(fr, "candidate is never checked.", 80, 1100, 60, 700, C["fg"], "lm", a, label="rule:2")
        d.end_card(fr, S[5])
        if check:
            fr.check_safe()
        return fr.img
    return frame


if __name__ == "__main__":
    sys.exit(d.main_cli(__name__ if __name__ != "__main__" else "v13_find_the_bug", frame_fn, S, STEM, HOOK,
                        HOOK_PX, 13, [0.0, 3.0, 5.5, 7.6, 9.5, 13.5, 17.5, 21.0], "v13"))
