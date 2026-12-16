"""Video 17 (pilot): two pointers, narrated. Free TTS voice (careeros_voice.py), word-by-word captions,
something new on screen every 1-2 s, the music bed far under the voice.

Same pattern as v15 (sorted array, target 10), but the voice drives the timing: every pointer move,
sum and verdict lands on the word that says it. The steps are computed, not typed.

Usage (from scripts/video):
  python3 v17_narrated_two_pointers.py voice  --out out/   # TTS + timings (out/<stem>.timing.json)
  python3 v17_narrated_two_pointers.py stills --out out/ [--times 0,3,8]
  python3 v17_narrated_two_pointers.py render --out out/
"""
from __future__ import annotations

import json
import os
import sys

import careeros_drill as d
import careeros_video as cv
from careeros_video import C, Frame, clamp01, ease_in_out, ease_out_back, font, pulse

STEM = "2026-12-16-two-pointers-narrated"
NUMS = [1, 3, 4, 6, 8, 11]
TARGET = 10
WORD = {0: "zero", 1: "one", 3: "three", 4: "four", 6: "six", 8: "eight", 9: "nine", 10: "ten", 11: "eleven",
        12: "twelve", 14: "fourteen", 7: "seven", 5: "five"}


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


def script() -> list[dict]:
    """The narration, one beat per line. Step lines are built from the computed walk."""
    beats = [
        {"say": "Two numbers that add up to ten. Find them, with no hash map.", "kind": "hook"},
        {"say": "The array is sorted. So, one pointer at each end.", "kind": "setup"},
    ]
    for i, (l, r, s) in enumerate(STEPS):
        a, b = NUMS[l], NUMS[r]
        if s > TARGET:
            tail = "Too big. Move the right one in." if i < 2 else "Too big."
        elif s < TARGET:
            tail = "Too small. Move the left one in." if i < 2 else "Too small."
        else:
            tail = "Found it."
        show = f"{a} plus {b} is {s}. {tail}"
        beats.append({"say": f"{WORD[a]} plus {WORD[b]} is {WORD[s]}. {tail}", "show": show, "kind": "step", "i": i})
    beats.append({"say": "Too big, move the right one in. Too small, move the left one in. No extra memory.", "kind": "rule"})
    beats.append({"say": "Career O S counts your LeetCode time. Free Chrome extension.",
                  "show": "CareerOS counts your LeetCode time. Free Chrome extension.", "kind": "end"})
    return beats


HOOK_PX = 116
HOOK = [[("Sum to 10.", False)], [("No", False), ("hash map.", True)]]
CELLS = d.Cells(NUMS, x0=90, y=820, cw=120, ch=120, gap=16, size=60)
CAP_Y = 1325
CAP_PX = 74


# ---------------------------------------------------------------- timing
def script_hash() -> str:
    import hashlib

    return hashlib.sha256(json.dumps(script(), sort_keys=True).encode()).hexdigest()[:16]


def timing_path(out_dir: str) -> str:
    return os.path.join(out_dir, f"{STEM}.timing.json")


def make_voice(out_dir: str) -> str:
    import careeros_music
    import careeros_voice as vo

    sc = script()
    beats = [vo.Beat(b["say"], b.get("show", "")) for b in sc]
    voice, beats = vo.build(beats, lead=0.25)
    end = beats[-1].t1 + 2.2
    voice = __import__("numpy").pad(voice, (0, max(0, int(end * vo.SR_OUT) - len(voice))))
    music = careeros_music.render(end, 17)
    wav = os.path.join(out_dir, f"{STEM}-voice.wav")
    vo.write_wav(wav, vo.mix(voice, music))
    data = {"script": script_hash(), "end": end, "beats": [
        {**s, "show": b.show, "t0": b.t0, "t1": b.t1, "words": [[w.text, w.t0, w.t1] for w in b.words]}
        for s, b in zip(sc, beats)]}
    with open(timing_path(out_dir), "w") as fh:
        json.dump(data, fh, indent=1)
    return wav


class T:
    """Timing loaded from the JSON the `voice` step wrote."""

    def __init__(self, path: str):
        with open(path) as fh:
            self.data = json.load(fh)
        self.end = self.data["end"]
        self.beats = self.data["beats"]
        self.by_kind = {}
        for b in self.beats:
            self.by_kind.setdefault(b["kind"], []).append(b)
        self.chunks = self._chunks()

    def word(self, beat: dict, token: str, nth: int = 0) -> float:
        k = 0
        for w, t0, _ in beat["words"]:
            if "".join(c for c in w.lower() if c.isalnum()).startswith(token):
                if k == nth:
                    return t0
                k += 1
        raise KeyError(token)

    def _chunks(self):
        """Caption chunks: up to 3 words / 16 letters, broken after punctuation. (words, t0, t1)."""
        out = []
        for b in self.beats:
            cur = []
            for w in b["words"]:
                cur.append(w)
                text = " ".join(x[0] for x in cur)
                if w[0][-1] in ".,!?" or len(cur) >= 3 or len(text) >= 16:
                    out.append(cur)
                    cur = []
            if cur:
                out.append(cur)
        res = []
        for k, ch in enumerate(out):
            t0 = ch[0][1]
            nxt = out[k + 1][0][1] if k + 1 < len(out) else self.end
            t1 = min(nxt, ch[-1][2] + 0.6)
            res.append((ch, t0, t1))
        return res

    def scenes(self) -> list[float]:
        cuts = [0.0] + [b["t0"] for b in self.beats[1:]] + [self.end]
        return [round(c * cv.FPS) / cv.FPS for c in cuts]


_T: T | None = None


def tm() -> T:
    global _T
    if _T is None:
        _T = T(os.environ["V17_TIMING"])
    return _T


# ---------------------------------------------------------------- drawing
def captions(fr: Frame, t: float):
    for words, t0, t1 in tm().chunks:
        if not (t0 - 0.02 <= t < t1):
            continue
        texts = [w[0] for w in words]
        px = CAP_PX
        while font(px, 800).getlength(" ".join(texts)) * 1.1 > 820 - 60 and px > 48:
            px -= 2
        f = font(px, 800)
        space = f.getlength(" ") * 1.4
        widths = [f.getlength(s) for s in texts]
        total = sum(widths) + space * (len(texts) - 1)
        x = 490 - total / 2
        pad_x, h = 30, px * 1.35
        d.rrect(fr, (x - pad_x, CAP_Y - h / 2, x + total + pad_x, CAP_Y + h / 2), fill=C["bg"], radius=26, alpha=0.92)
        for (s, w0, w1), wd in zip(words, widths):
            on = t >= w0
            cur = w0 <= t < w1 + 0.05
            col = C["primary"] if cur else C["fg"] if on else C["muted"]
            sc = 1 + 0.10 * pulse(t, w0, 0.22)
            d.text(fr, s, x + wd / 2, CAP_Y, px, 800, col, "mm", 1.0, label="cap", scale=sc)
            x += wd + space
        return


def pointer_pos(t: float, which: int) -> float:
    """Pointer index at time t; each move starts on the word "move" (or "too") and takes 0.35 s."""
    steps = tm().by_kind["step"]
    cur = STEPS[0][which]
    for k in range(1, len(STEPS)):
        prev = steps[k - 1]
        try:
            t_move = tm().word(prev, "move")
        except KeyError:
            t_move = tm().word(prev, "too")
        if t < t_move:
            return cur
        nxt = STEPS[k][which]
        p = ease_in_out(clamp01((t - t_move) / 0.35))
        if p < 1:
            return cur + (nxt - cur) * p
        cur = nxt
    return cur


def frame_fn(style_name: str = "narrated"):
    def frame(t: float, check: bool = True):
        T_ = tm()
        hook_b = T_.by_kind["hook"][0]
        setup = T_.by_kind["setup"][0]
        steps = T_.by_kind["step"]
        rule = T_.by_kind["rule"][0]
        end = T_.by_kind["end"][0]
        fr = Frame(d.background(t), t)

        # hook (complete at frame 0 = cover), then out when the setup line starts
        d.hook(fr, HOOK, HOOK_PX, 330, setup["t0"])
        # small "hash map" crossed when the voice says "no hash map"
        t_no = T_.word(hook_b, "no")
        if t_no <= t < setup["t0"] + 0.1:
            a = d.window(t, t_no, setup["t0"])
            d.badge(fr, False, 820, 760, 80, a, ease_out_back(clamp01((t - t_no) / 0.3)))

        # cover (frame 0) already shows the subject: chip, the puzzle line, the array and both pointers
        walk_a = 1 - clamp01((t - rule["t0"]) / 0.3)
        if t < setup["t0"] + 0.1:
            a = d.window(t, -1, setup["t0"])
            d.chip(fr, "Two pointers", alpha=a)
            sc = 1 + 0.06 * pulse(t, T_.word(hook_b, "ten"), 0.3)
            d.rrect(fr, (490 - 340 * sc, 1145 - 78 * sc, 490 + 340 * sc, 1145 + 78 * sc), fill=C["primary"], radius=40,
                    alpha=a)
            d.text(fr, "? + ? = 10", 490, 1145, 108, 800, C["primary_fg"], "mm", a, use_mono=True, label="puzzle",
                   scale=sc)
        if t < rule["t0"] + 0.35:
            sorted_t = T_.word(setup, "sorted")
            found_t = T_.word(steps[-1], "found")
            states = []
            for i in range(len(NUMS)):
                st = d.CellState()
                # cells drop in one after another, then a sweep lights them on "sorted"
                st.hi = max(st.hi, 0.85 * pulse(t, sorted_t + i * 0.07, 0.35))
                if t >= found_t and i in (STEPS[-1][0], STEPS[-1][1]):
                    st.ok = d.ramp(t, found_t, 0.25)
                    st.hi = 0
                    st.lift = 16 * pulse(t, found_t, 0.5)
                elif t >= steps[0]["t0"] and i in (round(pointer_pos(t, 0)), round(pointer_pos(t, 1))):
                    st.hi = 0.85
                states.append(st)
            CELLS.draw(fr, states, walk_a)
            d.text(fr, f"target = {TARGET}", 90, 740, 50, 700, C["muted"], "lm", walk_a * d.ramp(t, setup["t0"], 0.3),
                   use_mono=True, label="target")
            t_end = T_.word(setup, "end")
            sc = 1 + 0.25 * pulse(t, t_end, 0.35)  # pointers bounce on "each end"
            CELLS.pointer(fr, pointer_pos(t, 0), "L", C["primary"], walk_a)
            CELLS.pointer(fr, pointer_pos(t, 1), "R", C["primary"], walk_a)
            if sc > 1.01:
                for i in (STEPS[0][0], STEPS[0][1]):
                    d.rrect(fr, (CELLS.cx(i) - 70 * sc, CELLS.y - 10, CELLS.cx(i) + 70 * sc, CELLS.y + CELLS.ch + 10),
                            outline=C["primary"], width=6, radius=26, alpha=(sc - 1) * 4)
            # current step: chip, sum built word by word, verdict
            k = None
            for i, s in enumerate(steps):
                if t >= s["t0"] - 0.05:
                    k = i
            if k is not None and t < rule["t0"] + 0.3:
                s = steps[k]
                l, r, total = STEPS[k]
                d.chip(fr, f"Step {k + 1} of {len(STEPS)}", alpha=walk_a)
                a1 = walk_a * d.ramp(t, s["t0"] - 0.03, 0.15)
                t_is = T_.word(s, "is")
                lhs = f"{NUMS[l]} + {NUMS[r]}"
                eq = lhs + (f" = {total}" if t >= t_is else "")
                sc = 1 + 0.08 * pulse(t, t_is, 0.25)
                d.text(fr, eq, 490, 460, 110, 800, C["fg"], "mm", a1, use_mono=True, label="eq", scale=sc)
                try:
                    t_v = T_.word(s, "too")
                    big = total > TARGET
                    msg, col = ("too big" if big else "too small"), C["muted"]
                except KeyError:
                    t_v, msg, col = T_.word(s, "found"), "found it", d.OK
                if t >= t_v:
                    av = walk_a * d.ramp(t, t_v, 0.15)
                    arrow = "" if total == TARGET else ("  R <-" if total > TARGET else "  L ->")
                    d.text(fr, msg + arrow, 490, 600, 60, 800, col, "mm", av, use_mono=True, label="verdict",
                           scale=1 + 0.12 * pulse(t, t_v, 0.25))
                if total == TARGET and t >= t_v:
                    d.badge(fr, True, 490, 1150, 96, walk_a, ease_out_back(clamp01((t - t_v) / 0.35)))

        # rule: three short lines that arrive on the words that say them
        if rule["t0"] - 0.05 <= t < end["t0"] + 0.1:
            a_out = 1 - clamp01((t - end["t0"]) / 0.25)
            rows = [("too", 0, "Too big?", "R moves left."), ("too", 1, "Too small?", "L moves right.")]
            for n, (tok, nth, q, ans) in enumerate(rows):
                t0 = T_.word(rule, tok, nth)
                a = d.ramp(t, t0, 0.2) * a_out
                dx = max(0.0, 40 * (1 - ease_out_back(clamp01((t - t0) / 0.3))))
                y = 470 + n * 220
                d.text(fr, q, 80 + dx, y, 76, 800, C["fg"], "lm", a, label=f"rule:q{n}")
                d.text(fr, ans, 80 + dx, y + 90, 76, 800, C["primary"], "lm", a, label=f"rule:a{n}")
            t_mem = T_.word(rule, "no", 0)
            a = d.ramp(t, t_mem, 0.2) * a_out
            d.rrect(fr, (80, 930, 900, 1080), fill=d.mix(C["card"], C["primary"], 0.18), outline=C["primary"], width=4,
                    radius=28, alpha=a)
            d.text(fr, "O(1) extra space", 490, 1005, 72, 800, C["primary"], "mm", a, use_mono=True, label="rule:o1",
                   scale=1 + 0.06 * pulse(t, t_mem, 0.3))

        d.end_card(fr, end["t0"])
        captions(fr, t)
        if check:
            fr.check_safe()
        return fr.img
    return frame


def _job(t0: float, t1: float, path: str):
    cv.encode_scene(frame_fn(), t0, t1, path)


def main():
    import argparse
    from multiprocessing import Pool

    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["voice", "stills", "check", "render"])
    ap.add_argument("--out", default="out")
    ap.add_argument("--times", default="")
    ap.add_argument("--jobs", type=int, default=2)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    tp = timing_path(a.out)
    stale = True
    if os.path.exists(tp):
        with open(tp) as fh:
            stale = json.load(fh).get("script") != script_hash()  # narration changed: rebuild the voice
    if a.cmd == "voice" or stale:
        print(make_voice(a.out))
        if a.cmd == "voice":
            return 0
    os.environ["V17_TIMING"] = os.path.abspath(tp)
    T_ = tm()
    f = frame_fn()
    if a.cmd == "stills":
        times = [float(x) for x in a.times.split(",")] if a.times else [b["t0"] + 0.6 for b in T_.beats]
        for t in times:
            p = os.path.join(a.out, f"v17-{t:05.2f}.png")
            f(t).save(p)
            print(p)
    elif a.cmd == "check":
        n = round(T_.end * cv.FPS)
        for i in range(n):
            f(i / cv.FPS)
        print(f"{n} frames inside the safe box, {T_.end:.1f} s")
    else:
        sc = T_.scenes()
        parts = [os.path.join(a.out, f"v17-scene{k + 1}.mp4") for k in range(len(sc) - 1)]
        with Pool(a.jobs) as pool:
            pool.starmap(_job, [(sc[k], sc[k + 1], parts[k]) for k in range(len(parts))])
        out = os.path.join(a.out, f"{STEM}.mp4")
        cv.join_scenes(parts, out, STEM, os.path.join(a.out, f"{STEM}-voice.wav"))
        cv.save_cover(f(0.0), os.path.join(a.out, f"{STEM}.cover.jpg"))
        for p in parts:
            os.remove(p)
        print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
