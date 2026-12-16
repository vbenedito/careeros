"""PST-38: the four templates of a `video_spec`, drawn with the style D kit (`careeros_drill.py`).

Each `build_*` takes a validated spec (see `video_spec.py`) and returns a `Built`: the frame function, the
scene start times, the hook and the default still times. Every step, count and window is computed from the
data (as `v12`, `v14`, `v15` and `v16` computed theirs); no step is typed in a spec. The drawing code
follows those scripts, which stay as they are for the records that name them in `render`.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable

import careeros_bold as b
import careeros_drill as d
import careeros_video as cv
from careeros_video import C, Frame, clamp01, ease_in_out, ease_out_back, ease_out_cubic, mix, pulse
from video_spec import SpecError, sliding_window_steps, two_pointer_steps


@dataclass
class Built:
    frame_fn: Callable[[float], object]  # frame(t, check=True) -> PIL image
    scenes: list[float]  # scene start times, the last one is the end
    hook: list  # [[(text, accent)]] lines, as careeros_bold wants them
    hook_px: float
    times: list[float]  # default stills
    lines: list = None  # narration: per scene (say, show) or None; the last one is set by narrate.py


# Letter names for the voice (a single letter alone is often read as a word: "a", "I").
LETTER = dict(zip("abcdefghijklmnopqrstuvwxyz", ["ay", "bee", "see", "dee", "ee", "ef", "jee", "aitch", "eye", "jay",
                                                    "kay", "el", "em", "en", "oh", "pee", "cue", "ar", "ess", "tee",
                                                    "you", "vee", "double you", "ex", "why", "zee"]))


def _hook(spec) -> tuple[list, float]:
    lines = [[(ln["text"], ln["accent"])] for ln in spec["hook"]]
    try:
        px = b.fit_size(lines, 116, min_px=110)
    except AssertionError as e:
        raise SpecError(f"video_spec.hook: {e}") from e
    return lines, px


def _times(S: list[float]) -> list[float]:
    end = S[-1]
    return [0.0] + [round(min(S[k] + 1.2, end - 0.1), 2) for k in range(1, len(S) - 1)]


def _fit_mono(s: str, max_px: float, width: float) -> float:
    """Largest mono size up to max_px where `s` is at most `width` wide (an advance is 0.6 em)."""
    return min(max_px, math.floor(width / (0.6 * max(1, len(s)))))


# ---------------------------------------------------------------- two_pointers (v15)
def build_two_pointers(spec) -> Built:
    NUMS, TARGET = spec["nums"], spec["target"]
    STEPS = two_pointer_steps(NUMS, TARGET)
    assert STEPS is not None and STEPS[-1][2] == TARGET
    STEP, T0 = 2.0, 2.5
    T_RULE = T0 + STEP * len(STEPS) + 0.8
    END = T_RULE + 7.5 + 3.5
    S = [0.0] + [T0 + STEP * i for i in range(len(STEPS))] + [T_RULE, T_RULE + 7.5, END]
    hook, hook_px = _hook(spec)
    n = len(NUMS)
    cw = min(120, (800 - (n - 1) * 16) / n)
    CELLS = d.Cells(NUMS, x0=90, y=900, cw=cw, ch=120, gap=16, size=60)

    def pos(t: float, which: int) -> float:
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

    def frame(t: float, check: bool = True, overlay=None):
        fr = Frame(d.background(t), t)
        d.hook(fr, hook, hook_px, 330, S[1])
        walk_a = 1.0 if t < T_RULE else 1 - clamp01((t - T_RULE) / 0.3)
        found_t = S[len(STEPS)]
        if t < T_RULE + 0.3:
            k = step_index(t)
            states = []
            for i in range(n):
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
                eq = f"{NUMS[l]} + {NUMS[r]} = {s}"
                d.text(fr, eq, 490, 480, _fit_mono(eq, 104, 760), 800, C["fg"], "mm", eq_a, use_mono=True, label="eq")
                if s > TARGET:
                    msg, col = "too big: move R left", C["muted"]
                elif s < TARGET:
                    msg, col = "too small: move L right", C["muted"]
                else:
                    msg, col = "found it", d.OK
                d.text(fr, msg, 490, 620, 56, 700, col, "mm", eq_a, use_mono=True, label="verdict")
                if s == TARGET:
                    d.badge(fr, True, 490, 1210, 90, eq_a, ease_out_back(clamp01((t - found_t - 0.45) / 0.35)))
        d.caption(fr, [[("Too big?", False), ("R moves left.", True)], [("Too small?", False), ("L moves right.", True)]],
                  420, S[-3], S[-2], 76)
        a = d.window(t, S[-3] + 1.6, S[-2])
        d.text(fr, "O(1) extra space.", 80, 860, 72, 800, C["primary"], "lm", a, label="rule:1")
        d.end_card(fr, S[-2])
        if overlay:
            overlay(fr)  # narration captions (narrate.py), drawn last and checked against the boxes above
        if check:
            fr.check_safe()
        return fr.img

    lines = [(f"Find two numbers that add up to {TARGET}. No hash map.",) * 2]
    for i, (l, r, s_) in enumerate(STEPS):
        a, b_ = NUMS[l], NUMS[r]
        lead = "One pointer at each end. " if i == 0 else ""
        if s_ > TARGET:
            tail = "Too big. Move the right one in." if i < 2 else "Too big."
        elif s_ < TARGET:
            tail = "Too small. Move the left one in." if i < 2 else "Too small."
        else:
            tail = "Found it."
        lines.append((f"{lead}{a} plus {b_} is {s_}. {tail}",) * 2)
    lines.append(("Too big, move the right one in. Too small, move the left one in. No extra memory.",) * 2)
    lines.append(None)  # end card: narrate.END_LINE
    return Built(frame, S, hook, hook_px, _times(S), lines)


# ---------------------------------------------------------------- sliding_window (v16)
def build_sliding_window(spec) -> Built:
    WORD = spec["word"]
    STEPS = sliding_window_steps(WORD)
    BEST, BEST_START = STEPS[-1][2], STEPS[-1][3]
    STEP, T0 = 1.25, 2.5
    T_ANS = T0 + STEP * len(STEPS) + 0.3
    T_RULE = T_ANS + 4.0
    END = T_RULE + 5.5 + 3.5
    S = [0.0] + [T0 + STEP * i for i in range(len(STEPS))] + [T_ANS, T_RULE, T_RULE + 5.5, END]
    hook, hook_px = _hook(spec)
    n = len(WORD)
    CELLS = d.Cells(list(WORD), x0=94, y=900, cw=min(86, (812 - (n - 1) * 12) / n), ch=110, gap=12, size=56)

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

    def frame(t: float, check: bool = True, overlay=None):
        fr = Frame(d.background(t), t)
        d.hook(fr, hook, hook_px, 300, S[1])
        if t < T_RULE + 0.3:
            a = 1.0 if t < T_RULE else 1 - clamp01((t - T_RULE) / 0.3)
            k = k_at(t)
            ans = t >= T_ANS
            states = []
            for i in range(n):
                st = d.CellState()
                if ans:
                    inside = BEST_START <= i < BEST_START + BEST
                    st.ok = d.ramp(t, T_ANS, 0.3) if inside else 0.0
                    st.dim = 0.0 if inside else d.ramp(t, T_ANS, 0.3)
                elif k >= 0:
                    l, r = STEPS[k][0], STEPS[k][1]
                    st.hi = 0.85 if l <= i <= r else 0.0
                    st.dim = 0.6 if i > r else 0.0
                    if i == r and STEPS[k][4]:
                        st.lift = 16 * pulse(t, S[1 + k], 0.45)
                states.append(st)
            CELLS.draw(fr, states, a)
            if k >= 0 and not ans:
                le, re = edges(t)
                CELLS.bracket(fr, le, re, a)
                l, r, best, _bs, jumped = STEPS[k]
                d.chip(fr, f"Step {k + 1}", alpha=a)
                d.text(fr, f"window: {WORD[l:r + 1]}", 94, 470, 72, 800, C["fg"], "lm", a, use_mono=True, label="win")
                note = f"'{WORD[r]}' repeats: left jumps" if jumped else f"add '{WORD[r]}'"
                d.text(fr, note, 94, 580, 52, 700, C["primary"] if jumped else C["muted"], "lm", a, use_mono=True,
                       label="note")
                d.text(fr, f"best = {best}", 94, 1160, 72, 800, C["primary"], "lm", a, use_mono=True, label="best")
            if ans:
                aa = a * d.ramp(t, T_ANS, 0.3)
                d.text(fr, f"answer: {BEST}", 94, 470, 96, 800, d.OK, "lm", aa, use_mono=True, label="ans")
                d.text(fr, f"\"{WORD[BEST_START:BEST_START + BEST]}\"", 94, 600, 72, 800, C["fg"], "lm", aa,
                       use_mono=True, label="ans:s")
                d.badge(fr, True, 820, 470, 90, aa, ease_out_back(clamp01((t - T_ANS) / 0.35)))
                d.text(fr, f"{n} steps. One pass.", 94, 1160, 60, 700, C["fg"], "lm", aa, label="ans:pass")
        d.caption(fr, [[("Repeat inside?", False)], [("Move the", False), ("left edge.", True)]], 420, S[-3], S[-2], 92)
        a = d.window(t, S[-3] + 1.6, S[-2])
        d.text(fr, "One pass: O(n).", 80, 860, 72, 800, C["primary"], "lm", a, label="rule:1")
        d.end_card(fr, S[-2])
        if overlay:
            overlay(fr)  # narration captions (narrate.py), drawn last and checked against the boxes above
        if check:
            fr.check_safe()
        return fr.img

    lines = [("Find the longest run of letters with no repeat. One pass.",) * 2]
    for i, (l, r, _best, _bs, jumped) in enumerate(STEPS):
        ch = WORD[r]
        if jumped:
            lines.append((f"{LETTER[ch].capitalize()} repeats. Move the left edge.", f"{ch} repeats. Move the left edge."))
        else:
            lines.append((f"Add {LETTER[ch]}.", f"Add {ch}."))
    lines.append((f"The longest run is {BEST} letters.",) * 2)
    lines.append(("A repeat inside the window? Move the left edge. One pass.",) * 2)
    lines.append(None)
    return Built(frame, S, hook, hook_px, _times(S), lines)


# ---------------------------------------------------------------- keyword_sheet (v14)
NUMBER_WORDS = {3: "three", 4: "four", 5: "five", 6: "six"}


def _wrap(s: str, width: int = 14) -> list[str]:
    """Greedy word wrap: the lines of a pattern name on the big screen."""
    lines, cur = [], ""
    for w in s.split(" "):
        if cur and len(cur) + 1 + len(w) > width:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    lines.append(cur)
    return lines


def build_keyword_sheet(spec) -> Built:
    PAIRS = [(f"\"{p['keyword']}\"", p["pattern"]) for p in spec["pairs"]]
    n = len(PAIRS)
    BEATS = [5.5] + [3.0] * (n - 2) + [3.5]
    T0 = 2.5
    STARTS = [T0 + sum(BEATS[:i]) for i in range(n)]
    SHEET = T0 + sum(BEATS)
    END = SHEET + 4.0 + 3.5
    S = [0.0] + STARTS + [SHEET, SHEET + 4.0, END]
    hook, hook_px = _hook(spec)
    big = []  # per pair: (lines, size) of the pattern on the big screen
    for i, (_q, pat) in enumerate(PAIRS):
        lines = [[(w, True)] for w in _wrap(pat)]
        try:
            big.append((lines, b.fit_size(lines, 120, min_px=80)))
        except AssertionError as e:
            raise SpecError(f"video_spec.pairs.{i}.pattern: {e}") from e
    PITCH = min(140, (1280 - 540) // n)  # rows end above the caption band (narrate.CAP_Y)
    sheet = []  # per pair: (keyword size, pattern size) on the sheet, shrunk together to fit one row
    avail = 872 - 108 - 28
    for i, (q, pat) in enumerate(PAIRS):
        qw = 0.6 * 36 * (len(q) - 2)
        pw = cv.font(42, 800).getlength(pat)
        k = min(1.0, avail / (qw + pw))
        if k < 0.7:
            raise SpecError(f"video_spec.pairs.{i}: keyword and pattern are too long together for the sheet")
        sheet.append((36 * k, 42 * k))

    def beat(fr: Frame, i: int):
        t = fr.t
        t0, t1 = S[1 + i], S[2 + i]
        a = d.window(t, t0, t1, 0.18)
        if a <= 0:
            return
        quote, pat = PAIRS[i]
        d.chip(fr, f"{i + 1} / {n}", alpha=a)
        d.text(fr, "If the problem says", 80, 420, 56, 700, C["muted"], "lm", a, label="b:if")
        e = ease_out_cubic(clamp01((t - t0) / 0.3))
        d.rrect(fr, (80, 490, 900, 650), fill=C["card"], outline=C["border"], width=3, radius=28, alpha=a)
        d.text(fr, quote, 490, 570, _fit_mono(quote, 64, 740), 700, C["fg"], "mm", a, use_mono=True,
               label="b:quote", dy=20 * (1 - e))
        a2 = a * clamp01((t - t0 - 0.55) / 0.2)
        d.text(fr, "it usually means", 80, 760, 56, 700, C["muted"], "lm", a2, label="b:means")
        pop = ease_out_back(clamp01((t - t0 - 0.7) / 0.35))
        if a2 > 0:
            lines, size = big[i]
            b.draw_hook(fr, lines, size * (0.85 + 0.15 * min(pop, 1.0)), 840, t_in=t0 + 0.7, t_out=t1, weight=800)

    def sheet_screen(fr: Frame):
        t = fr.t
        a = d.window(t, S[-3], S[-2])
        if a <= 0:
            return
        d.text(fr, f"All {NUMBER_WORDS[n]} on", 80, 330, 76, 800, C["fg"], "lm", a, label="s:1")
        d.text(fr, "one screen.", 80, 420, 76, 800, C["primary"], "lm", a, label="s:2")
        for i, (quote, pat) in enumerate(PAIRS):
            ai = a * clamp01((t - S[-3] - 0.1 * i) / 0.25)
            y = 540 + i * PITCH
            d.rrect(fr, (80, y, 900, y + PITCH - 22), fill=C["card"], outline=C["border"], width=3, radius=22, alpha=ai)
            d.text(fr, quote.strip('"'), 108, y + (PITCH - 22) / 2, sheet[i][0], 700, C["fg"], "lm", ai, use_mono=True,
                   label=f"s:q{i}")
            d.text(fr, pat, 872, y + (PITCH - 22) / 2, sheet[i][1], 800, C["primary"], "rm", ai, label=f"s:p{i}")

    def frame(t: float, check: bool = True, overlay=None):
        fr = Frame(d.background(t), t)
        d.hook(fr, hook, hook_px, 330, S[1])
        if t < S[1]:  # cover subject: the first keyword already on screen
            d.rrect(fr, (80, 860, 900, 1020), fill=C["card"], outline=C["border"], width=3, radius=28)
            d.text(fr, PAIRS[0][0], 490, 940, _fit_mono(PAIRS[0][0], 64, 740), 700, C["fg"], "mm", 1.0,
                   use_mono=True, label="cover:quote")
            d.text(fr, "Heuristics, not rules.", 80, 1110, 56, 700, C["muted"], "lm", 1.0, label="cover:sub")
        for i in range(n):
            beat(fr, i)
        sheet_screen(fr)
        d.end_card(fr, S[-2])
        if overlay:
            overlay(fr)  # narration captions (narrate.py), drawn last and checked against the boxes above
        if check:
            fr.check_safe()
        return fr.img

    lines = [(f"{NUMBER_WORDS[n].capitalize()} words that give the pattern away.",) * 2]
    for i, (q, pat) in enumerate(PAIRS):
        lines.append((f"If it says {q.strip(chr(34))}, think {pat}.",) * 2)
    lines.append((f"All {NUMBER_WORDS[n]} on one screen. Save it.",) * 2)
    lines.append(None)
    return Built(frame, S, hook, hook_px, _times(S), lines)


# ---------------------------------------------------------------- binary_race (v12)
def build_binary_race(spec) -> Built:
    N = spec["size"]
    STEPS = N.bit_length()  # = ceil(log2(N + 1)): 2^STEPS > N, so STEPS checks always suffice
    END = 24.5
    S = [0.0, 3.0, 10.5, 14.5, 21.0, END]  # hook, race, result, rule, end
    hook, hook_px = _hook(spec)
    RACE0 = S[1] + 0.4
    LOOP_DONE = S[2] - 0.6
    BIN_STEP = 4.0 / STEPS  # the binary side always takes 4 seconds
    BIN_DONE = RACE0 + STEPS * BIN_STEP

    R = [N]
    r = N
    while r > 1:
        r = math.ceil((r - 1) / 2)  # mid is checked, the bigger side stays
        R.append(max(r, 1))
    assert len(R) - 1 <= STEPS and 2 ** STEPS > N and len(R) >= 6, (len(R), STEPS)

    def loop_value(t: float) -> int:
        return int(round(N * clamp01((t - RACE0) / (LOOP_DONE - RACE0))))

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
        panel(fr, 330, 720, "Loop, worst case", a)
        v = loop_value(t)
        d.counter(fr, v, 490, 500, 120, C["fg"], a)
        d.text(fr, "checks", 490, 600, 44, 600, C["muted"], "mm", a, label="loop:unit")
        p = v / N
        d.rrect(fr, (120, 650, 860, 676), fill=C["border"], radius=13, alpha=a)
        if p > 0:
            d.rrect(fr, (120, 650, 120 + 740 * p, 676), fill=C["muted"], radius=13, alpha=a)
        panel(fr, 770, 1290, "Binary search", a)
        k = bin_steps(t)
        done = t >= BIN_DONE
        col = d.OK if done else C["primary"]
        pop = 1 + 0.12 * pulse(t, BIN_DONE, 0.5)
        d.counter(fr, k, 490, 945, 150 * pop, col, a)
        d.text(fr, "checks", 490, 1050, 44, 600, C["muted"], "mm", a, label="bin:unit")
        rr = R[min(k, len(R) - 1)]
        w = 740 * rr / N
        d.rrect(fr, (120, 1110, 860, 1146), fill=C["border"], radius=18, alpha=a)
        d.rrect(fr, (120, 1110, 120 + max(w, 10), 1146), fill=col, radius=18, alpha=a)
        msg = "found it" if done else f"left to search: {rr:,}"
        d.text(fr, msg, 120, 1210, 44, 600, d.OK if done else C["fg"], "lm", a, use_mono=True, label="bin:range")
        if done:
            d.badge(fr, True, 820, 1210, 72, a, ease_out_back(clamp01((t - BIN_DONE) / 0.35)))

    def result(fr: Frame):
        t = fr.t
        a = d.window(t, S[2], S[3])
        if a <= 0:
            return
        d.rrect(fr, (80, 480, 900, 720), fill=C["card"], outline=C["border"], width=3, radius=32, alpha=a)
        d.text(fr, "Loop, worst case", 120, 560, 52, 700, C["muted"], "lm", a, label="res:loop")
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
            rows = [(f"{R[i]:,}", i) for i in (0, 1, 2, 3)] + [("…", None), (f"{R[-1]:,}", len(R) - 1),
                                                             ("found", STEPS)]
            for j, (s, i) in enumerate(rows):
                aj = a * clamp01((t - S[3] - 1.6 - j * 0.25) / 0.25)
                y = 720 + j * 80
                d.text(fr, s, 120, y, 60, 800, d.OK if i == STEPS else C["fg"], "lm", aj, use_mono=True,
                       label=f"rule:{j}")
                if i is not None:
                    lab = "start" if i == 0 else f"after check {i}"
                    d.text(fr, lab, 860, y, 44, 600, C["muted"], "rm", aj, use_mono=True, label=f"rule:s{j}")
            d.text(fr, "Each check cuts it in half.", 80, 1270, 52, 700, C["primary"], "lm",
                   a * clamp01((t - S[3] - 3.2) / 0.3), label="rule:half")

    sub2 = f"sorted list of {N:,}."

    def frame(t: float, check: bool = True, overlay=None):
        fr = Frame(d.background(t), t)
        d.hook(fr, hook, hook_px, 330, S[1])
        if t < S[1]:
            d.text(fr, "Find any number in a", 80, 900, 64, 600, C["fg"], "lm", 1.0, label="sub1")
            d.text(fr, sub2, 80, 985, 64 if len(sub2) <= 24 else 56, 600, C["fg"], "lm", 1.0, label="sub2")
            d.chip(fr, "Interview pattern", y=1120)
        race(fr)
        result(fr)
        rule(fr)
        d.end_card(fr, S[4])
        if overlay:
            overlay(fr)  # narration captions (narrate.py), drawn last and checked against the boxes above
        if check:
            fr.check_safe()
        return fr.img

    lines = [(f"Find one number in a sorted list of {N:,}.",) * 2,
             (f"A loop may check all {N:,}. Binary search cuts the list in half each time.",) * 2,
             (f"{STEPS} checks at most. Not {N:,}.",) * 2,
             ("Sorted input? Think binary search.",) * 2,
             None]
    return Built(frame, S, hook, hook_px, _times(S), lines)


BUILDERS = {
    "two_pointers": build_two_pointers,
    "sliding_window": build_sliding_window,
    "keyword_sheet": build_keyword_sheet,
    "binary_race": build_binary_race,
}


def build(spec) -> Built:
    """The video of a validated spec. Duration is checked against PST-09 (20 to 45 s)."""
    built = BUILDERS[spec["template"]](spec)
    dur = built.scenes[-1]
    if not 20.0 <= dur <= 45.0:
        raise SpecError(f"video_spec: the video would last {dur:.1f} s, 20 to 45 s needed")
    return built
