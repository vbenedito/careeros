"""Narration for any `video_spec` template (#375, after the pilot #373).

Each template gives one spoken line per scene (`Built.lines`, built from the spec data like its steps).
Every line is spoken by the free voice of `careeros_voice.py`. Each scene then lasts as long as its line
(plus a short margin), and the template's own animation for that scene is time-warped to fit: scene k
of the template, [S[k], S[k+1]), is played over [N[k], N[k+1]). Captions show the words of the line,
a few at a time, with the spoken word in `primary`; they sit in a fixed band at the bottom of the safe
box and must not touch anything readable that the template draws (checked on every frame).

The timing (new scene starts and estimated word times) is computed once by `make()` and saved as JSON
next to the video, so worker processes draw the frames without running the voice again (`load()`).
Without narration (`render.py render --no-voice`) a template renders exactly as before.
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Callable

import careeros_drill as d
from careeros_video import C, Frame, font, pulse

END_LINE = ("Career O S counts your study time on the sites you choose. Free Chrome extension.",
            "CareerOS counts your study time on the sites you choose. Free Chrome extension.")
LEAD = 0.12  # silence before each line, s
TAIL = 0.30  # after each line, s
END_TAIL = 1.4  # after the last line, s
MIN_SCENE = 0.9  # a scene without a line lasts at most this
KEEP = 0.55  # a scene with a line keeps at least this share of its template time (room for its animation)
MIN_TOTAL, MAX_TOTAL = 20.5, 45.0  # PST-09 length (with a margin at the bottom)

CAP_Y = 1345  # centre of the caption band (safe box bottom is 1400)
CAP_PX = 64
CAP_MAX_W = 820 - 60
CAP_PAD_X = 28


@dataclass
class Narrated:
    frame_fn: Callable[[float], object]
    scenes: list[float]
    hook: list
    hook_px: float
    times: list[float]


def plan(S: list[float], voice: list[float | None]) -> list[float]:
    """New scene starts. voice[k] is the spoken length of scene k's line (None: no line)."""
    n = len(S) - 1
    assert len(voice) == n, (len(voice), n)
    durs = []
    for k in range(n):
        if voice[k] is None:
            durs.append(min(S[k + 1] - S[k], MIN_SCENE))
        else:
            spoken = LEAD + voice[k] + (END_TAIL if k == n - 1 else TAIL)
            durs.append(max(spoken, KEEP * (S[k + 1] - S[k])))
    total = sum(durs)
    if total < MIN_TOTAL:  # too short for PST-09: give every scene its share of the missing time
        durs = [x * MIN_TOTAL / total for x in durs]
    if sum(durs) > MAX_TOTAL:
        raise ValueError(f"narrated video would last {sum(durs):.1f} s, at most {MAX_TOTAL:.0f} s")
    out = [0.0]
    for x in durs:
        out.append(out[-1] + x)
    # whole frames, so the scene files join without a gap
    return [round(x * 30) / 30 for x in out]


def warp(t: float, S: list[float], N: list[float]) -> float:
    """Template time for video time t."""
    if t <= 0:
        return t
    for k in range(len(N) - 1):
        if t < N[k + 1]:
            return S[k] + (t - N[k]) * (S[k + 1] - S[k]) / (N[k + 1] - N[k])
    return S[-1] - 1e-6


def chunks(beats: list[dict], end: float) -> list[tuple[list, float, float]]:
    """Caption chunks: up to 3 words or 16 letters, broken after punctuation; (words, t0, t1)."""
    groups = []
    for b in beats:
        cur = []
        for w in b["words"]:
            cur.append(w)
            text = " ".join(x[0] for x in cur)
            if w[0][-1] in ".,!?;:" or len(cur) >= 3 or len(text) >= 16:
                groups.append(cur)
                cur = []
        if cur:
            groups.append(cur)
    out = []
    for i, g in enumerate(groups):
        nxt = groups[i + 1][0][1] if i + 1 < len(groups) else end
        out.append((g, g[0][1], min(nxt, g[-1][2] + 0.6)))
    return out


def _overlaps(a, b) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def draw_captions(fr: Frame, t: float, caps):
    for words, t0, t1 in caps:
        if not (t0 - 0.02 <= t < t1):
            continue
        texts = [w[0] for w in words]
        px = CAP_PX
        while font(px, 800).getlength(" ".join(texts)) * 1.12 > CAP_MAX_W and px > 44:
            px -= 2
        f = font(px, 800)
        space = f.getlength(" ") * 1.4
        widths = [f.getlength(s) for s in texts]
        total = sum(widths) + space * (len(texts) - 1)
        x = 490 - total / 2
        h = px * 1.35
        band = (x - CAP_PAD_X, CAP_Y - h / 2, x + total + CAP_PAD_X, CAP_Y + h / 2)
        clash = [lab for lab, box in fr.boxes if _overlaps(box, band)]
        if clash:
            raise AssertionError(f"t={t:.2f}s caption band overlaps {clash}")
        d.rrect(fr, band, fill=C["bg"], radius=24, alpha=0.92)
        for (s, w0, w1), wd in zip(words, widths):
            cur = w0 <= t < w1 + 0.05
            col = C["primary"] if cur else C["fg"] if t >= w0 else C["muted"]
            d.text(fr, s, x + wd / 2, CAP_Y, px, 800, col, "mm", 1.0, label="cap",
                   scale=1 + 0.08 * pulse(t, w0, 0.22))
            x += wd + space
        return


def fake_timing(built, sec_per_char: float = 0.075) -> dict:
    """Timing without the voice (tests, CI): each line lasts about as long as Kokoro speaks it."""
    import careeros_voice as vo

    lines = lines_of(built)
    voice = [None if ln is None else sec_per_char * len(ln[0]) for ln in lines]
    N = plan(built.scenes, voice)
    beats = []
    for k, ln in enumerate(lines):
        if ln:
            t0 = N[k] + LEAD
            beats.append({"scene": k, "say": ln[0], "show": ln[1], "t0": t0, "t1": t0 + voice[k],
                          "words": [[w.text, w.t0, w.t1] for w in vo.word_times(ln[1], voice[k], t0)]})
    return {"template_scenes": built.scenes, "scenes": N, "beats": beats}


def lines_of(built) -> list[tuple[str, str] | None]:
    lines = list(built.lines)
    assert len(lines) == len(built.scenes) - 1, "one line (or None) per scene"
    lines[-1] = END_LINE  # every template ends on the end card
    return lines


def make(built, out_json: str, out_wav: str, music_seed: int | None) -> dict:
    """Speak every line, plan the scenes, write the voice + music WAV and the timing JSON."""
    import numpy as np

    import careeros_voice as vo

    lines = lines_of(built)
    idx = [k for k, ln in enumerate(lines) if ln]
    clips = vo.synth([lines[k][0] for k in idx])
    voice: list[float | None] = [None] * len(lines)
    for k, x in zip(idx, clips):
        voice[k] = len(x) / vo.SR_OUT
    N = plan(built.scenes, voice)
    track = np.zeros(int(math.ceil(N[-1] * vo.SR_OUT)) + 1, np.float32)
    beats = []
    for k, x in zip(idx, clips):
        t0 = N[k] + LEAD
        i0 = int(round(t0 * vo.SR_OUT))
        track[i0:i0 + len(x)] += x[: len(track) - i0]
        words = vo.word_times(lines[k][1], len(x) / vo.SR_OUT, t0)
        beats.append({"scene": k, "say": lines[k][0], "show": lines[k][1], "t0": t0, "t1": t0 + len(x) / vo.SR_OUT,
                      "words": [[w.text, round(w.t0, 3), round(w.t1, 3)] for w in words]})
    music = None
    if music_seed is not None:
        import careeros_music

        music = careeros_music.render(N[-1], music_seed)
    vo.write_wav(out_wav, vo.mix(track, music))
    data = {"template_scenes": built.scenes, "scenes": N, "beats": beats}
    with open(out_json, "w") as fh:
        json.dump(data, fh, indent=1)
    return data


def apply(built, data: dict) -> Narrated:
    """The narrated video: warped template frames plus captions."""
    S, N = data["template_scenes"], data["scenes"]
    if [round(x, 4) for x in S] != [round(x, 4) for x in built.scenes]:
        raise ValueError("timing JSON does not belong to this spec (scenes differ); run render again")
    caps = chunks(data["beats"], N[-1])

    def frame(t: float, check: bool = True):
        return built.frame_fn(warp(t, S, N), check, overlay=lambda fr: draw_captions(fr, t, caps))

    times = [0.0] + [round(min(N[k] + 1.0, N[-1] - 0.1), 2) for k in range(1, len(N) - 1)]
    return Narrated(frame, N, built.hook, built.hook_px, times)


def load(built, path: str) -> Narrated:
    with open(path) as fh:
        return apply(built, json.load(fh))
