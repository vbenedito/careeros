"""Drill style kit (style D, 2026-12-06): fast, motion-first parts for interview-pattern videos.

Reuses the engine (careeros_video.py) for colours, Mona Sans, frames, checks and encoding, and the
bold kit (careeros_bold.py) for the hook with its `primary` block. Adds:

- `background(t)`: the bold gradient plus a faint code grid that drifts, so the frame never stands still.
- `mono(size, weight)`: JetBrains Mono (SIL OFL 1.1, vendored in `fonts/`) for code, arrays and counters.
- `text(...)`: one line of text that records its box for the safe-box check.
- `Cells`: a row of array cells with highlight, dim and pointer labels (`L`, `R`, `mid`).
- `CodeCard`: a code panel with line numbers, simple keyword colouring and a line highlight.
- `counter(...)`, `countdown(...)`, `badge(...)`: big tabular numbers, a 5-second ring, a check or cross mark.
- `end_card(...)`: the end screen of video-formats.md 1.3 (Free Chrome extension, mark, CareerOS).

Style D rules (video-formats.md 2.7): frame 0 is the cover and already shows the hook and the subject;
something changes every 1.2 to 3 seconds; right and wrong answers use `ok` and `bad` colours AND a written
mark (a check or a cross), so meaning never rests on colour alone.
"""
from __future__ import annotations

import math
import os
from dataclasses import dataclass, field
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont

import careeros_bold as b
import careeros_video as cv
from careeros_video import C, W, H, Frame, clamp01, contrast, ease_in_out, ease_out_back, ease_out_cubic, font, mix

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, "fonts")

# Answer colours (style D only): green and red that pass 4.5:1 on the darkest and the brightest background.
OK = (0x4A, 0xDE, 0x80)
BAD = (0xF8, 0x71, 0x71)
GRID_A = 0.07  # grid line alpha over the background
GRID_STEP = 60
GLOW_A = 0.10  # weaker primary glow than style B, so muted, primary and answer colours pass 4.5:1 on bare bg


# ---------------------------------------------------------------- background
@lru_cache(maxsize=1)
def _grid_layer() -> Image.Image:
    g = Image.new("RGBA", (W + GRID_STEP, H + GRID_STEP), (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    col = C["primary"] + (int(255 * GRID_A),)
    for x in range(0, W + GRID_STEP + 1, GRID_STEP):
        d.line((x, 0, x, H + GRID_STEP), fill=col, width=2)
    for y in range(0, H + GRID_STEP + 1, GRID_STEP):
        d.line((0, y, W + GRID_STEP, y), fill=col, width=2)
    return g


def _base(t: float) -> Image.Image:
    off = b.pan_offset(t)
    return b._tall_background(560, 1060, 600, GLOW_A).crop((0, off, W, off + H))


def background(t: float) -> Image.Image:
    im = _base(t).convert("RGBA")
    off = int((t * 18) % GRID_STEP)  # 18 px a second, diagonal
    im.alpha_composite(_grid_layer().crop((off, off, off + W, off + H)))
    return im.convert("RGB")


@lru_cache(maxsize=1)
def bg_brightest() -> tuple:
    """Brightest background pixel in the safe box (gradient + glow + one grid line)."""
    x0, y0, x1, y1 = cv.SAFE
    reg = b._tall_background(560, 1060, 600, GLOW_A).crop((x0, y0, x1, y1 + b.PAN))
    data = reg.get_flattened_data() if hasattr(reg, "get_flattened_data") else reg.getdata()
    return mix(max(data, key=sum), C["primary"], GRID_A)


# ---------------------------------------------------------------- fonts
@lru_cache(maxsize=4)
def _mono_path(weight: int) -> str:
    w = 800 if weight >= 800 else 700 if weight >= 600 else 400
    out = os.path.join(cv.CACHE, f"jetbrains-mono-{w}.ttf")
    if not os.path.exists(out):
        from fontTools.ttLib import TTFont

        os.makedirs(cv.CACHE, exist_ok=True)
        f = TTFont(os.path.join(FONTS, f"jetbrains-mono-latin-{w}-normal.woff2"))
        f.flavor = None
        f.save(out)
    return out


@lru_cache(maxsize=256)
def mono(size: float, weight: int = 400) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(_mono_path(weight), round(size * 4) / 4)


# ---------------------------------------------------------------- primitives
def ramp(t: float, start: float, dur: float = 0.3) -> float:
    return ease_in_out((t - start) / dur)


def window(t: float, t0: float, t1: float, fade: float = 0.25) -> float:
    """1 inside [t0, t1], fading in and out over `fade` seconds."""
    return clamp01(min((t - t0) / fade + 1, (t1 - t) / fade)) if t0 - fade < t < t1 + fade else 0.0


def _layer() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    return lay, ImageDraw.Draw(lay)


def text(fr: Frame, s: str, x: float, y: float, size: float, weight: int = 700, color=None, anchor: str = "lm",
         alpha: float = 1.0, use_mono: bool = False, label: str = "text", dy: float = 0.0, scale: float = 1.0):
    if alpha <= 0.01 or not s:
        return None
    f = (mono if use_mono else font)(size * scale, weight)
    lay, d = _layer()
    col = (color or C["fg"]) + (int(255 * clamp01(alpha)),)
    d.text((x, y + dy), s, font=f, fill=col, anchor=anchor, **cv.text_kwargs())
    fr.img.paste(lay, (0, 0), lay)
    bb = d.textbbox((x, y + dy), s, font=f, anchor=anchor, **cv.text_kwargs())
    if alpha > 0.5:
        fr.readable(label, bb)
    return bb


def rrect(fr: Frame, box, fill=None, outline=None, width: int = 3, radius: int = 24, alpha: float = 1.0):
    if alpha <= 0.01:
        return
    lay, d = _layer()
    a = int(255 * clamp01(alpha))
    d.rounded_rectangle(box, radius=radius, fill=(fill + (a,)) if fill else None,
                        outline=(outline + (a,)) if outline else None, width=width)
    fr.img.paste(lay, (0, 0), lay)


def hook(fr: Frame, lines, size: float, y: float, t_out: float, weight: int = 800):
    """The bold hook (complete at frame 0, primary block on the marked phrase)."""
    if fr.t < t_out + 0.05:
        b.draw_hook(fr, lines, size, y, t_in=0.0, t_out=t_out, weight=weight)


def caption(fr: Frame, lines, y: float, t0: float, t1: float, size: float = 88, weight: int = 800):
    """A short on-screen line or two, using the hook drawing (sizes below 110 px are body lines)."""
    if t0 - 0.05 <= fr.t <= t1:
        b.draw_hook(fr, lines, b.fit_size(lines, size, min_px=56), y, t_in=t0, t_out=t1, weight=weight, in_dur=0.3)


def chip(fr: Frame, s: str, x: float = 80, y: float = 262, alpha: float = 1.0):
    if alpha > 0.01:
        b.draw_label_chip(fr, s, x=x, y=y, alpha=alpha)


# ---------------------------------------------------------------- counter, countdown, badge
def counter(fr: Frame, value: int, x: float, y: float, size: float = 120, color=None, alpha: float = 1.0,
            anchor: str = "mm", label: str = "counter"):
    return text(fr, f"{value:,}", x, y, size, 800, color or C["fg"], anchor, alpha, use_mono=True, label=label)


def countdown(fr: Frame, t: float, t0: float, secs: int, cx: float, cy: float, r: float = 70, alpha: float = 1.0):
    """A ring that empties over `secs` seconds with the whole seconds left in the middle."""
    if alpha <= 0.01 or t < t0 - 0.3:
        return
    left = max(0.0, secs - (t - t0))
    lay, d = _layer()
    a = int(255 * clamp01(alpha))
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=C["border"] + (a,), width=12)
    frac = left / secs
    if frac > 0:
        d.arc((cx - r, cy - r, cx + r, cy + r), start=-90, end=-90 + 360 * frac,
              fill=(BAD if left <= 1.5 else C["primary"]) + (a,), width=12)
    fr.img.paste(lay, (0, 0), lay)
    n = math.ceil(left) if left > 0 else 0
    text(fr, str(n), cx, cy, r * 0.95, 800, C["fg"], "mm", alpha, use_mono=True, label="countdown")


def badge(fr: Frame, good: bool, cx: float, cy: float, size: float = 64, alpha: float = 1.0, pop: float = 1.0):
    """A filled circle with a check (good) or a cross (bad), drawn as lines (no glyph needed)."""
    if alpha <= 0.01:
        return
    r = size / 2 * pop
    lay, d = _layer()
    a = int(255 * clamp01(alpha))
    col = OK if good else BAD
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=col + (a,))
    ink = C["primary_fg"] + (a,)
    w = max(4, int(size * 0.12))
    if good:
        d.line([(cx - r * 0.45, cy + r * 0.02), (cx - r * 0.12, cy + r * 0.35), (cx + r * 0.48, cy - r * 0.32)],
               fill=ink, width=w, joint="curve")
    else:
        k = r * 0.38
        d.line((cx - k, cy - k, cx + k, cy + k), fill=ink, width=w)
        d.line((cx - k, cy + k, cx + k, cy - k), fill=ink, width=w)
    fr.img.paste(lay, (0, 0), lay)
    fr.readable("badge", (cx - r, cy - r, cx + r, cy + r))


# ---------------------------------------------------------------- array cells
@dataclass
class CellState:
    hi: float = 0.0  # 0..1 primary fill
    dim: float = 0.0  # 0..1 faded out (outside the search range)
    ok: float = 0.0  # 0..1 green fill (found)
    lift: float = 0.0  # px up


@dataclass
class Cells:
    values: list
    x0: float = 80
    y: float = 900
    cw: float = 120
    ch: float = 120
    gap: float = 16
    size: float = 56

    def cx(self, i: float) -> float:
        return self.x0 + i * (self.cw + self.gap) + self.cw / 2

    def width(self) -> float:
        n = len(self.values)
        return n * self.cw + (n - 1) * self.gap

    def draw(self, fr: Frame, states: list[CellState], alpha: float = 1.0):
        if alpha <= 0.01:
            return
        for i, v in enumerate(self.values):
            s = states[i] if i < len(states) else CellState()
            x = self.x0 + i * (self.cw + self.gap)
            y = self.y - s.lift
            a = alpha * (1 - 0.72 * s.dim)
            fill = mix(mix(C["card"], C["primary"], s.hi), OK, s.ok)
            outline = mix(C["border"], C["fg"], max(s.hi, s.ok) * 0.6)
            rrect(fr, (x, y, x + self.cw, y + self.ch), fill=fill, outline=outline, width=3, radius=20, alpha=a)
            ink = C["primary_fg"] if max(s.hi, s.ok) >= 0.5 else C["fg"]  # never a mid mix (contrast)
            text(fr, str(v), x + self.cw / 2, y + self.ch / 2, self.size, 800, ink, "mm", a, use_mono=True,
                 label=f"cell{i}")

    def pointer(self, fr: Frame, i: float, name: str, color=None, alpha: float = 1.0, below: bool = True, row: int = 0):
        """A small triangle and a name under (or over) cell i; i may be fractional while it moves."""
        if alpha <= 0.01:
            return
        cx = self.cx(i)
        col = color or C["primary"]
        lay, d = _layer()
        a = int(255 * clamp01(alpha))
        if below:
            ty = self.y + self.ch + 18 + row * 110
            d.polygon([(cx, ty), (cx - 18, ty + 26), (cx + 18, ty + 26)], fill=col + (a,))
            ly = ty + 62
        else:
            ty = self.y - 18
            d.polygon([(cx, ty), (cx - 18, ty - 26), (cx + 18, ty - 26)], fill=col + (a,))
            ly = ty - 62
        fr.img.paste(lay, (0, 0), lay)
        text(fr, name, cx, ly, 44, 800, col, "mm", alpha, use_mono=True, label=f"ptr:{name}")

    def bracket(self, fr: Frame, i0: float, i1: float, alpha: float = 1.0, color=None, pad: float = 10):
        """An outline around cells i0..i1 (a sliding window)."""
        if alpha <= 0.01:
            return
        x0 = self.x0 + i0 * (self.cw + self.gap) - pad
        x1 = self.x0 + i1 * (self.cw + self.gap) + self.cw + pad
        rrect(fr, (x0, self.y - pad, x1, self.y + self.ch + pad), outline=color or C["primary"], width=8, radius=28,
              alpha=alpha)


# ---------------------------------------------------------------- code card
KEYWORDS = {"def", "return", "while", "if", "else", "elif", "for", "in", "and", "or", "not", "None", "True", "False"}


@dataclass
class CodeCard:
    lines: list[str]
    x0: float = 80
    y0: float = 560
    w: float = 820
    size: float = 38
    lh: float = 62

    def height(self) -> float:
        return len(self.lines) * self.lh + 60

    def line_y(self, k: int) -> float:
        return self.y0 + 30 + k * self.lh + self.lh / 2

    def draw(self, fr: Frame, alpha: float = 1.0, hi_line: int | None = None, hi_amt: float = 0.0, hi_color=None,
             override: dict | None = None):
        """override: {line index: replacement text} (used for the fixed line)."""
        if alpha <= 0.01:
            return
        rrect(fr, (self.x0, self.y0, self.x0 + self.w, self.y0 + self.height()), fill=C["card"], outline=C["border"],
              width=3, radius=28, alpha=alpha * 0.96)
        if hi_line is not None and hi_amt > 0:
            y = self.line_y(hi_line)
            rrect(fr, (self.x0 + 12, y - self.lh / 2 + 4, self.x0 + self.w - 12, y + self.lh / 2 - 4),
                  fill=mix(C["card"], hi_color or BAD, 0.28), outline=hi_color or BAD, width=4, radius=14,
                  alpha=alpha * hi_amt)
        f = mono(self.size, 400)
        fb = mono(self.size, 700)
        for k, ln in enumerate(self.lines):
            ln = (override or {}).get(k, ln)
            y = self.line_y(k)
            x = self.x0 + 30
            text(fr, f"{k + 1}", x, y, self.size * 0.8, 400, C["muted"], "lm", alpha, use_mono=True, label=f"ln{k}")
            x += 64
            lay, d = _layer()
            a = int(255 * clamp01(alpha))
            for tok in _tokens(ln):
                is_kw = tok.strip() in KEYWORDS
                ff = fb if is_kw else f
                col = C["primary"] if is_kw else C["fg"]
                d.text((x, y), tok, font=ff, fill=col + (a,), anchor="lm")
                x += d.textlength(tok, font=ff)
            fr.img.paste(lay, (0, 0), lay)
            fr.readable(f"code{k}", (self.x0 + 30, y - self.lh / 2, x, y + self.lh / 2))


def _tokens(line: str) -> list[str]:
    out, cur = [], ""
    for ch in line:
        if ch.isalnum() or ch == "_":
            cur += ch
        else:
            if cur:
                out.append(cur)
                cur = ""
            out.append(ch)
    if cur:
        out.append(cur)
    return out


# ---------------------------------------------------------------- end card
def end_card(fr: Frame, t0: float, line: str = "Free Chrome extension.", sub: str = "Link in profile"):
    """Video-formats.md 1.3: line, mark above CareerOS, small line, on a card panel."""
    t = fr.t
    if t < t0 - 0.05:
        return
    a = ramp(t, t0, 0.35)
    cx = 490
    rrect(fr, (80, 560, 900, 1120), fill=C["card"], outline=C["border"], width=3, radius=40, alpha=a * 0.96)
    text(fr, line, cx, 660, 64 if len(line) <= 22 else 54, 700, C["fg"], "mm", a, label="end:line")
    text(fr, "CareerOS", cx, 980, 88, 700, C["primary"], "mm", a, label="end:name")
    if sub:
        text(fr, sub, cx, 1065, 44, 600, C["muted"], "mm", a, label="end:link")
    p = (t - (t0 + 0.15)) / 0.5
    if p > 0:
        cv.draw_logo(fr, cv.MARK_DARK, cx, 815, 160, clamp01(p * 2.5), 0.6 + 0.4 * ease_out_back(p, 1.8))


# ---------------------------------------------------------------- checks
def contrast_pairs() -> dict:
    hi = bg_brightest()
    pairs = {
        "fg on brightest bg": (contrast(C["fg"], hi), 4.5),
        "muted on brightest bg": (contrast(C["muted"], hi), 4.5),
        "primary on brightest bg": (contrast(C["primary"], hi), 4.5),
        "ok on brightest bg": (contrast(OK, hi), 4.5),
        "bad on brightest bg": (contrast(BAD, hi), 4.5),
        "fg on card": (contrast(C["fg"], C["card"]), 4.5),
        "muted on card (line numbers)": (contrast(C["muted"], C["card"]), 4.5),
        "primary on card (keywords)": (contrast(C["primary"], C["card"]), 4.5),
        "primary_fg on primary (lit cell)": (contrast(C["primary_fg"], C["primary"]), 4.5),
        "primary_fg on lit cell at 0.85": (contrast(C["primary_fg"], mix(C["card"], C["primary"], 0.85)), 4.5),
        "primary_fg on lit cell at 0.5 (switch point, 0.3 s ramps only; large text)": (contrast(C["primary_fg"], mix(C["card"], C["primary"], 0.5)), 3.0),
        "primary_fg on found cell at 0.5 (switch point, ramps only; large text)": (
            contrast(C["primary_fg"], mix(C["card"], OK, 0.5)), 3.0),
        "fg on cell below 0.5": (contrast(C["fg"], mix(C["card"], C["primary"], 0.5)), 4.5),
        "primary on result box (0.18)": (contrast(C["primary"], mix(C["card"], C["primary"], 0.18)), 4.5),
        "primary_fg on ok (found cell)": (contrast(C["primary_fg"], OK), 4.5),
        "fg on bad-tinted line": (contrast(C["fg"], mix(C["card"], BAD, 0.28)), 4.5),
        "fg on ok-tinted line": (contrast(C["fg"], mix(C["card"], OK, 0.28)), 4.5),
        "card cell on bg (graphic)": (contrast(C["border"], C["bg"]), 1.0),
    }
    pairs.update({f"bold: {k}": v for k, v in b.contrast_pairs().items()})
    return pairs


def run_checks(frame, end: float, hook_lines, hook_px: float) -> list[str]:
    report = []
    for name, (v, need) in contrast_pairs().items():
        report.append(f"{name}: {v:.2f}:1 (needs {need})")
        if v < need:
            raise SystemExit(f"contrast check failed: {name}")
    b.check_hook(hook_lines, hook_px)
    report.append(f"hook: {hook_px} px, {len(hook_lines)} lines")
    report.append(f"thumbnail: hook cap height {b.check_thumbnail(hook_px):.1f} px at 200 px wide (needs 15)")
    n = round(end * cv.FPS)
    for i in range(n):
        frame(i / cv.FPS)
    report.append(f"{n} frames inside the safe box")
    return report


def main_cli(module_name: str, frame_fn, scenes: list[float], stem: str, hook_lines, hook_px: float, seed: int,
             default_times: list[float], prefix: str):
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["stills", "check", "render"])
    ap.add_argument("--style", default="drill", choices=["drill"])
    ap.add_argument("--out", default="out")
    ap.add_argument("--times", default="")
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--music-seed", type=int, default=seed, help="seed of the code-made music bed")
    ap.add_argument("--no-music", action="store_true", help="silent audio track instead")
    a = ap.parse_args()
    if a.cmd != "check":
        os.makedirs(a.out, exist_ok=True)
    f = frame_fn(a.style)
    if a.cmd == "stills":
        times = [float(x) for x in a.times.split(",")] if a.times else default_times
        for t in times:
            p = os.path.join(a.out, f"{prefix}-{t:05.2f}.png")
            f(t).save(p)
            print(p)
    elif a.cmd == "check":
        print("\n".join(run_checks(f, scenes[-1], hook_lines, hook_px)))
    else:
        print(cv.render_video(module_name, a.style, scenes, a.out, stem, None if a.no_music else a.music_seed,
                              a.jobs, cover_t=0.0))
