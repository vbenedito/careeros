"""Video 15: "Sum to 10. No hash map." (pillar A "Spot the pattern", visual walk-through, style D).

Two pointers on a sorted array (LeetCode 167 idea): start at both ends; sum too big -> move the right
pointer left; too small -> move the left pointer right. The steps below are computed, not typed.

Usage (from scripts/video):
  python3 v15_two_pointers.py check
  python3 v15_two_pointers.py stills --out out/
  python3 v15_two_pointers.py render --out out/
"""
from __future__ import annotations

import sys

import careeros_drill as d
from careeros_video import C, Frame, clamp01, ease_in_out, ease_out_back, pulse

STEM = "2026-12-11-two-pointers"
NUMS = [1, 3, 4, 6, 8, 11]
TARGET = 10


def walk() -> list[tuple[int, int, int]]:
    l, r, out = 0, len(NUMS) - 1, []
    while l < r:
        s = NUMS[l] + NUMS[r]
        out.append((l, r, s))
        if s == TARGET:
            return out
        if s > TARGET:
            r -= 1
        else:
            l += 1
    raise AssertionError("no pair")


STEPS = walk()
assert STEPS[-1][2] == TARGET and len(STEPS) == 5, STEPS
STEP = 2.0
T0 = 2.5
T_RULE = T0 + STEP * len(STEPS) + 0.8
END = T_RULE + 4.5 + 3.5
S = [0.0] + [T0 + STEP * i for i in range(len(STEPS))] + [T_RULE, T_RULE + 4.5, END]

HOOK_PX = 116
HOOK = [[("Sum to 10.", False)], [("No", False), ("hash map.", True)]]
CELLS = d.Cells(NUMS, x0=90, y=900, cw=120, ch=120, gap=16, size=60)


def pos(t: float, which: int) -> float:
    """Pointer index at time t, moving 0.4 s at the start of each step."""
    cur = STEPS[0][which]
    for i, st in enumerate(STEPS):
        t0 = S[1 + i]
        if t >= t0:
            cur_prev = cur
            cur = st[which]
            p = ease_in_out(clamp01((t - t0) / 0.4))
            val = cur_prev + (cur - cur_prev) * p
        else:
            break
    else:
        return cur
    return val if t >= S[1] else STEPS[0][which]


def step_index(t: float) -> int:
    k = 0
    for i in range(len(STEPS)):
        if t >= S[1 + i]:
            k = i
    return k


def frame_fn(style_name: str = "drill"):
    def frame(t: float, check: bool = True):
        fr = Frame(d.background(t), t)
        d.hook(fr, HOOK, HOOK_PX, 330, S[1])
        walk_a = 1.0 if t < T_RULE else 1 - clamp01((t - T_RULE) / 0.3)
        found_t = S[len(STEPS)]
        if t < T_RULE + 0.3:
            k = step_index(t)
            states = []
            for i in range(len(NUMS)):
                st = d.CellState()
                if t >= found_t + 0.5 and i in (STEPS[-1][0], STEPS[-1][1]):
                    st.ok = d.ramp(t, found_t + 0.5, 0.3)
                    st.lift = 14 * pulse(t, found_t + 0.5, 0.5)
                elif t >= S[1] and i in (round(pos(t, 0)), round(pos(t, 1))):
                    st.hi = 0.85
                states.append(st)
            CELLS.draw(fr, states, walk_a)
            d.text(fr, f"target = {TARGET}", 90, 820, 52, 700, C["muted"], "lm", walk_a, use_mono=True, label="target")
            if t >= S[1] - 0.05:
                a = walk_a * d.ramp(t, S[1], 0.3)
                CELLS.pointer(fr, pos(t, 0), "L", C["primary"], a)
                CELLS.pointer(fr, pos(t, 1), "R", C["primary"], a)
                l, r, s = STEPS[k]
                d.chip(fr, f"Step {k + 1}", alpha=a)
                eq_a = a * clamp01((t - S[1 + k] - 0.45) / 0.2)
                d.text(fr, f"{NUMS[l]} + {NUMS[r]} = {s}", 490, 480, 104, 800, C["fg"], "mm", eq_a, use_mono=True,
                       label="eq")
                if s > TARGET:
                    msg, col = "too big: move R left", d.BAD
                elif s < TARGET:
                    msg, col = "too small: move L right", d.BAD
                else:
                    msg, col = "found it", d.OK
                d.text(fr, msg, 490, 620, 56, 700, col, "mm", eq_a, use_mono=True, label="verdict")
                if s == TARGET:
                    d.badge(fr, True, 490, 1260, 90, eq_a, ease_out_back(clamp01((t - found_t - 0.45) / 0.35)))
                else:
                    d.text(fr, f"{len(STEPS)} steps in total", 90, 1260, 48, 600, C["muted"], "lm", 0.0)
        # rule
        d.caption(fr, [[("Too big?", False), ("R moves left.", True)], [("Too small?", False), ("L moves right.", True)]],
                  420, S[-3], S[-2], 76)
        a = d.window(t, S[-3] + 1.6, S[-2])
        d.text(fr, "Sorted array, pair sum:", 80, 820, 60, 700, C["fg"], "lm", a, label="rule:1")
        d.text(fr, "O(n) time, O(1) space.", 80, 905, 60, 800, C["primary"], "lm", a, use_mono=True, label="rule:2")
        d.text(fr, "Practice: LeetCode 167", 80, 1080, 52, 700, C["fg"], "lm", a, use_mono=True, label="rule:3")
        d.end_card(fr, S[-2])
        if check:
            fr.check_safe()
        return fr.img
    return frame


if __name__ == "__main__":
    sys.exit(d.main_cli(__name__ if __name__ != "__main__" else "v15_two_pointers", frame_fn, S, STEM, HOOK,
                        HOOK_PX, 15, [0.0, 3.4, 5.6, 7.6, 9.6, 11.8, 14.5, 18.5], "v15"))
