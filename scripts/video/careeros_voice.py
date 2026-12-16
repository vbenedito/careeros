"""Narration kit (pilot, 2026-12-15): free English TTS voice, word timings and the voice + music mix.

The voice is Kokoro-82M (Apache 2.0) through `kokoro-onnx`. It runs on the CPU, needs no API key and
costs nothing. Model files (about 350 MB) come from the kokoro-onnx GitHub release `model-files-v1.0`:
`kokoro-v1.0.onnx` and `voices-v1.0.bin`. Set CAREEROS_TTS_DIR to the folder that holds them.

A narration is a list of beats. Each beat is one short line, synthesized on its own, so every beat has
an exact start and end time. Words inside a beat get estimated times (by speech energy and word length),
which is close enough for word-by-word captions. `say` is the text spoken; `show` is the caption text
(they differ only where the TTS needs a spelling, for example "Career O S" for "CareerOS").
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

import numpy as np

SR_OUT = 48000
VOICE = "af_heart"
SPEED = 1.12
GAP = 0.12  # silence between beats, seconds


@dataclass
class Word:
    text: str
    t0: float
    t1: float


@dataclass
class Beat:
    say: str
    show: str = ""
    t0: float = 0.0
    t1: float = 0.0
    words: list[Word] = field(default_factory=list)


class VoiceUnavailable(RuntimeError):
    """The TTS package or its model files are missing (render.py prints this and exits 1)."""


def _tts():
    d = os.environ.get("CAREEROS_TTS_DIR", os.path.join(os.path.dirname(__file__), ".cache", "tts"))
    files = [os.path.join(d, "kokoro-v1.0.onnx"), os.path.join(d, "voices-v1.0.bin")]
    missing = [f for f in files if not os.path.isfile(f)]
    if missing:
        raise VoiceUnavailable(f"voice model files not found: {', '.join(missing)} (see scripts/video/README.md)")
    try:
        from kokoro_onnx import Kokoro
    except ImportError as e:
        raise VoiceUnavailable("kokoro-onnx is not installed (pip install kokoro-onnx soundfile)") from e
    return Kokoro(*files)


def _speech_span(x: np.ndarray, sr: int) -> tuple[float, float]:
    """First and last sample above a small energy floor (10 ms frames)."""
    hop = sr // 100
    n = len(x) // hop
    e = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1))
    on = np.where(e > max(e.max() * 0.06, 1e-4))[0]
    if len(on) == 0:
        return 0.0, len(x) / sr
    return on[0] * hop / sr, (on[-1] + 1) * hop / sr


def _weight(w: str) -> tuple[float, float]:
    core = re.sub(r"[^A-Za-z0-9]", "", w)
    digits = sum(c.isdigit() for c in core)
    syll = max(1, len(re.findall(r"[aeiouy]+", core.lower()))) + digits * 1.5
    pause = 2.2 if w[-1] in ".!?" else 1.2 if w[-1] in ",:;" else 0.0
    return syll + 0.15 * len(core), pause


def word_times(show: str, dur: float, t0: float = 0.0) -> list[Word]:
    """Estimated word times of `show` spoken over `dur` seconds from `t0` (by length and pauses)."""
    words = show.split()
    ws = [_weight(w) for w in words]
    total = sum(a + p for a, p in ws) - ws[-1][1]
    span = dur - 0.09
    pos = t0 + 0.03
    out = []
    for i, (w, (a, p)) in enumerate(zip(words, ws)):
        d0 = span * a / total
        out.append(Word(w, pos, pos + d0))
        pos += d0 + (span * p / total if i < len(words) - 1 else 0)
    return out


def synth(says: list[str]) -> list[np.ndarray]:
    """One trimmed mono clip at 48 kHz per line (speech start to speech end, small margins)."""
    from scipy.signal import resample_poly

    k = _tts()
    out = []
    for say in says:
        x, sr = k.create(say, voice=VOICE, speed=SPEED, lang="en-us")
        x = resample_poly(np.asarray(x, np.float64), SR_OUT, sr).astype(np.float32)
        s0, s1 = _speech_span(x, SR_OUT)
        out.append(x[max(0, int((s0 - 0.03) * SR_OUT)): int((s1 + 0.06) * SR_OUT)])
    return out


def build(beats: list[Beat], lead: float = 0.0) -> tuple[np.ndarray, list[Beat]]:
    """Synthesize every beat, place them one after another and estimate word times.
    Returns the mono voice track at 48 kHz and the beats with times filled in."""
    clips = synth([b.say for b in beats])
    chunks, t = [], lead
    if lead > 0:
        chunks.append(np.zeros(int(lead * SR_OUT), np.float32))
    for b, x in zip(beats, clips):
        if not b.show:
            b.show = b.say
        dur = len(x) / SR_OUT
        b.t0, b.t1 = t, t + dur
        b.words = word_times(b.show, dur, t)
        chunks.append(x)
        chunks.append(np.zeros(int(GAP * SR_OUT), np.float32))
        t = b.t1 + GAP
    return np.concatenate(chunks), beats


def mix(voice: np.ndarray, music: np.ndarray | None, music_db: float = -24.0) -> np.ndarray:
    """Stereo mix: voice in the middle, the music bed far below it (ducked a further 6 dB while the
    voice speaks). Peak-normalised; final loudness is set by ffmpeg (join_scenes)."""
    v = voice / (np.abs(voice).max() + 1e-9) * 0.9
    out = np.stack([v, v], axis=1)
    if music is not None:
        m = music if music.ndim == 2 else np.stack([music, music], axis=1)
        if m.shape[0] == 2 and m.shape[1] != 2:
            m = m.T  # (channels, samples) -> (samples, channels)
        m = m[: len(out)]
        if len(m) < len(out):
            m = np.pad(m, ((0, len(out) - len(m)), (0, 0)))
        hop = SR_OUT // 50
        env = np.abs(v)
        n = len(env) // hop + 1
        env = np.pad(env, (0, n * hop - len(env))).reshape(n, hop).max(axis=1)
        g = np.convolve(np.where(env > 0.05, 0.5, 1.0), np.ones(5) / 5, mode="same")  # 100 ms smoothing per hop
        duck = np.interp(np.arange(len(out)), np.arange(n) * hop + hop / 2, g)
        m = m / (np.abs(m).max() + 1e-9) * (10 ** (music_db / 20)) * duck[:, None]
        out = out + m
    return (out / (np.abs(out).max() + 1e-9) * 0.89).astype(np.float32)


def write_wav(path: str, x: np.ndarray):
    import soundfile as sf

    sf.write(path, x, SR_OUT, subtype="PCM_16")
