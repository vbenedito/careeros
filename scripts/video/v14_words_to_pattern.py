"""Video 14: "The problem tells you the pattern." (pillar A "Spot the pattern", cheat sheet, style D).

Six common keyword -> pattern pairs from interview problems, one per beat, then the whole sheet at once
so people can save it. These are heuristics ("usually"), not rules; the video says so.

Usage (from scripts/video):
  python3 v14_words_to_pattern.py check
  python3 v14_words_to_pattern.py stills --out out/
  python3 v14_words_to_pattern.py render --out out/
"""
from __future__ import annotations

import sys

import careeros_drill as d
from careeros_video import C, Frame, clamp01, ease_out_back, ease_out_cubic, mix

STEM = "2026-12-10-words-to-pattern"
PAIRS = [
    ("\"sorted array\"", "Binary search"),
    ("\"longest substring\"", "Sliding window"),
    ("\"shortest path, grid\"", "BFS"),
    ("\"k-th largest\"", "Heap"),
    ("\"all subsets\"", "Backtracking"),
    ("\"number of ways\"", "Dynamic programming"),
]
# Reference only: one LeetCode problem per pair (number and title as on leetcode.com), named in the captions.
PRACTICE = [(35, "Search Insert Position"), (3, "Longest Substring Without Repeating Characters"),
            (1091, "Shortest Path in Binary Matrix"), (215, "Kth Largest Element in an Array"), (78, "Subsets"),
            (70, "Climbing Stairs")]
# Timing (video formats 2.7): beat 1 reads 9 new words (5.5 s); later beats add only the keyword and the
# pattern, about 4 new words (3.0 s). The sheet repeats known words; its title is 5 new words (4.0 s).
BEATS = [5.5] + [3.0] * (len(PAIRS) - 2) + [3.5]  # the last pattern has two words
T0 = 2.5
STARTS = [T0 + sum(BEATS[:i]) for i in range(len(PAIRS))]
SHEET = T0 + sum(BEATS)
END = SHEET + 4.0 + 3.5
S = [0.0] + STARTS + [SHEET, SHEET + 4.0, END]

HOOK_PX = 112
HOOK = [[("6 words that", False)], [("point to", False)], [("the pattern.", True)]]


def beat(fr: Frame, i: int):
    t = fr.t
    t0, t1 = S[1 + i], S[2 + i]
    a = d.window(t, t0, t1, 0.18)
    if a <= 0:
        return
    quote, pat = PAIRS[i]
    d.chip(fr, f"{i + 1} / {len(PAIRS)}", alpha=a)
    d.text(fr, "If the problem says", 80, 420, 56, 700, C["muted"], "lm", a, label="b:if")
    e = ease_out_cubic(clamp01((t - t0) / 0.3))
    d.rrect(fr, (80, 490, 900, 650), fill=C["card"], outline=C["border"], width=3, radius=28, alpha=a)
    d.text(fr, quote, 490, 570, 64 if len(quote) <= 19 else 56, 700, C["fg"], "mm", a, use_mono=True,
           label="b:quote", dy=20 * (1 - e))
    a2 = a * clamp01((t - t0 - 0.55) / 0.2)
    d.text(fr, "it usually means", 80, 760, 56, 700, C["muted"], "lm", a2, label="b:means")
    pop = ease_out_back(clamp01((t - t0 - 0.7) / 0.35))
    if a2 > 0:
        lines = [[(pat, True)]] if len(pat) <= 14 else [[(w, True)] for w in pat.split(" ")]
        size = d.b.fit_size(lines, 120, min_px=80)
        d.b.draw_hook(fr, lines, size * (0.85 + 0.15 * min(pop, 1.0)), 840, t_in=t0 + 0.7, t_out=t1, weight=800)


def sheet(fr: Frame):
    t = fr.t
    a = d.window(t, S[-3], S[-2])
    if a <= 0:
        return
    d.text(fr, "All six on", 80, 330, 76, 800, C["fg"], "lm", a, label="s:1")
    d.text(fr, "one screen.", 80, 420, 76, 800, C["primary"], "lm", a, label="s:2")
    for i, (quote, pat) in enumerate(PAIRS):
        ai = a * clamp01((t - S[-3] - 0.1 * i) / 0.25)
        y = 540 + i * 140
        d.rrect(fr, (80, y, 900, y + 118), fill=C["card"], outline=C["border"], width=3, radius=22, alpha=ai)
        d.text(fr, quote.strip('"'), 108, y + 59, 36, 700, C["fg"], "lm", ai, use_mono=True, label=f"s:q{i}")
        d.text(fr, pat if len(pat) < 16 else "DP", 872, y + 59, 42, 800, C["primary"], "rm", ai, label=f"s:p{i}")


def frame_fn(style_name: str = "drill"):
    def frame(t: float, check: bool = True):
        fr = Frame(d.background(t), t)
        d.hook(fr, HOOK, HOOK_PX, 330, S[1])
        if t < S[1]:  # cover subject: the first keyword already on screen
            d.rrect(fr, (80, 860, 900, 1020), fill=C["card"], outline=C["border"], width=3, radius=28)
            d.text(fr, PAIRS[0][0], 490, 940, 64, 700, C["fg"], "mm", 1.0, use_mono=True, label="cover:quote")
            d.text(fr, "Heuristics, not rules.", 80, 1110, 56, 700, C["muted"], "lm", 1.0, label="cover:sub")
        for i in range(len(PAIRS)):
            beat(fr, i)
        sheet(fr)
        d.end_card(fr, S[-2])
        if check:
            fr.check_safe()
        return fr.img
    return frame


if __name__ == "__main__":
    sys.exit(d.main_cli("v14_words_to_pattern", frame_fn, S, STEM, HOOK,
                        HOOK_PX, 14, [0.0, 4.0, 8.6, 11.6, 17.6, 20.6, 25.0, 29.5], "v14"))
