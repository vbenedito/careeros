"""PST-38: the `video_spec` of a post record, validated in Python.

The schema is `VideoSpecSchema` in `packages/shared/src/posts.ts`; this file repeats its rules so the
renderer never trusts its input (same bounds, same cases in `fixtures/invalid-specs.json`, which a
test runs through both). A spec is plain data: `{"template": <name>, ...params}`. No code, no path,
no URL, no step list: the renderer computes every step from the data.

No Pillow and no ffmpeg here, so it can be imported anywhere.
"""
from __future__ import annotations

import json
import re

TEMPLATES = ("two_pointers", "sliding_window", "keyword_sheet", "binary_race")
VIDEO_TEXT = re.compile(r"[A-Za-z0-9 .,:;!?'\"()\[\]+\-=*/<>%#&_]+", re.ASCII)
NOT_A_URL = re.compile(r"https?:|www\.|\.com\b|\.dev\b|\.io\b", re.I)
MUSIC = re.compile(r"original:careeros_music:(\d{1,18})", re.ASCII)
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+){1,3}", re.ASCII)
DATE = re.compile(r"\d{4}-\d{2}-\d{2}", re.ASCII)
WORD = re.compile(r"[a-z]{5,10}", re.ASCII)
VIDEO_MIN_S, VIDEO_MAX_S = 20.0, 45.0


class SpecError(ValueError):
    """The record or its video_spec is not valid; the message says which field and why."""


def _is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _norm(v):
    """JSON `1000.0` is the number 1000 for the TypeScript schema; accept it the same way."""
    return int(v) if isinstance(v, float) and v.is_integer() else v


def _normalise(spec: dict) -> dict:
    for k in ("target", "size"):
        if k in spec:
            spec[k] = _norm(spec[k])
    if isinstance(spec.get("nums"), list):
        spec["nums"] = [_norm(n) for n in spec["nums"]]
    return spec


def _text(v, path: str, max_len: int) -> None:
    if not isinstance(v, str) or not 1 <= len(v) <= max_len:
        raise SpecError(f"{path}: text of 1 to {max_len} characters")
    if not VIDEO_TEXT.fullmatch(v):
        raise SpecError(f"{path}: use letters, digits, spaces and . , : ; ! ? ' \" ( ) [ ] + - = * / < > % # & _")
    if v != v.strip() or "  " in v:
        raise SpecError(f"{path}: no leading, trailing or double spaces")
    if NOT_A_URL.search(v):
        raise SpecError(f"{path}: no URLs")


def _keys(obj, path: str, allowed: set[str]) -> None:
    if not isinstance(obj, dict):
        raise SpecError(f"{path}: must be an object")
    extra = sorted(set(obj) - allowed)
    if extra:
        raise SpecError(f"{path}: unknown key {extra[0]!r}")
    missing = sorted(allowed - set(obj))
    if missing:
        raise SpecError(f"{path}: missing {missing[0]!r}")


def _hook(v, path: str) -> None:
    if not isinstance(v, list) or not 1 <= len(v) <= 3:
        raise SpecError(f"{path}: 1 to 3 lines")
    for i, line in enumerate(v):
        _keys(line, f"{path}.{i}", {"text", "accent"})
        _text(line["text"], f"{path}.{i}.text", 13)
        if not isinstance(line["accent"], bool):
            raise SpecError(f"{path}.{i}.accent: true or false")


def two_pointer_steps(nums: list[int], target: int):
    """[(left, right, sum)] of the walk, or None when no pair adds up to target."""
    left, right, out = 0, len(nums) - 1, []
    while left < right:
        s = nums[left] + nums[right]
        out.append((left, right, s))
        if s == target:
            return out
        if s > target:
            right -= 1
        else:
            left += 1
    return None


def sliding_window_steps(word: str) -> list[tuple[int, int, int, int, bool]]:
    """[(left, right, best, best_start, jumped)] after each letter."""
    last, left, best, best_start, out = {}, 0, 0, 0, []
    for right, ch in enumerate(word):
        jumped = ch in last and last[ch] >= left
        if jumped:
            left = last[ch] + 1
        last[ch] = right
        if right - left + 1 > best:
            best, best_start = right - left + 1, left
        out.append((left, right, best, best_start, jumped))
    return out


def validate_spec(spec) -> dict:
    """Return the spec when valid; raise SpecError naming the field otherwise."""
    if not isinstance(spec, dict):
        raise SpecError("video_spec: must be an object")
    spec = _normalise(spec)
    name = spec.get("template")
    if name not in TEMPLATES:
        raise SpecError(f"video_spec.template: one of {', '.join(TEMPLATES)}")
    base = {"template", "hook"}
    if name == "two_pointers":
        _keys(spec, "video_spec", base | {"nums", "target"})
        _hook(spec["hook"], "video_spec.hook")
        nums, target = spec["nums"], spec["target"]
        if not isinstance(nums, list) or not 4 <= len(nums) <= 8:
            raise SpecError("video_spec.nums: 4 to 8 numbers")
        for i, n in enumerate(nums):
            if not _is_int(n) or not 0 <= n <= 99:
                raise SpecError(f"video_spec.nums.{i}: whole number from 0 to 99")
        if not _is_int(target) or not 0 <= target <= 198:
            raise SpecError("video_spec.target: whole number from 0 to 198")
        if any(nums[i] < nums[i - 1] for i in range(1, len(nums))):
            raise SpecError("video_spec.nums: must be sorted, smallest first")
        steps = two_pointer_steps(nums, target)
        if steps is None:
            raise SpecError("video_spec.target: no two numbers add up to target")
        if not 3 <= len(steps) <= 8:
            raise SpecError(f"video_spec.target: the walk takes {len(steps)} steps, 3 to 8 make a 20 to 45 s video")
    elif name == "sliding_window":
        _keys(spec, "video_spec", base | {"word"})
        _hook(spec["hook"], "video_spec.hook")
        if not isinstance(spec["word"], str) or not WORD.fullmatch(spec["word"]):
            raise SpecError("video_spec.word: 5 to 10 lowercase letters")
        steps = sliding_window_steps(spec["word"])
        if not any(s[4] for s in steps) or steps[-1][2] < 2 or steps[-1][2] >= len(spec["word"]):
            raise SpecError("video_spec.word: the word needs a repeated letter and a best window of 2 letters "
                            "or more, shorter than the word")
    elif name == "keyword_sheet":
        _keys(spec, "video_spec", base | {"pairs"})
        _hook(spec["hook"], "video_spec.hook")
        pairs = spec["pairs"]
        if not isinstance(pairs, list) or not 3 <= len(pairs) <= 6:
            raise SpecError("video_spec.pairs: 3 to 6 pairs")
        for i, p in enumerate(pairs):
            _keys(p, f"video_spec.pairs.{i}", {"keyword", "pattern"})
            _text(p["keyword"], f"video_spec.pairs.{i}.keyword", 22)
            _text(p["pattern"], f"video_spec.pairs.{i}.pattern", 20)
            if any(len(w) > 12 for w in p["pattern"].split(" ")):
                raise SpecError(f"video_spec.pairs.{i}.pattern: each word of a pattern is 12 characters or fewer")
    else:  # binary_race
        _keys(spec, "video_spec", base | {"size"})
        _hook(spec["hook"], "video_spec.hook")
        if not _is_int(spec["size"]) or not 1000 <= spec["size"] <= 10_000_000:
            raise SpecError("video_spec.size: whole number from 1000 to 10000000")
    return spec


def load_record(path: str) -> dict:
    """Read a post record and return {"date", "slug", "stem", "video_spec", "seed"} (seed may be None)."""
    try:
        with open(path, encoding="utf-8") as f:
            rec = json.load(f)
    except (OSError, ValueError) as e:
        raise SpecError(f"{path}: cannot read the record as JSON ({e})") from e
    if not isinstance(rec, dict):
        raise SpecError("record: must be an object")
    if "render" in rec:
        raise SpecError("record: has a render field; render.py renders video_spec records only")
    if "video_spec" not in rec:
        raise SpecError("record: no video_spec")
    date, slug = rec.get("date"), rec.get("slug")
    if not isinstance(date, str) or not DATE.fullmatch(date):
        raise SpecError("record.date: YYYY-MM-DD")
    if not isinstance(slug, str) or len(slug) > 30 or not SLUG.fullmatch(slug):
        raise SpecError("record.slug: 2 to 4 lowercase words joined by hyphens, at most 30 characters")
    spec = validate_spec(rec["video_spec"])
    lic = rec.get("music_license")
    m = MUSIC.fullmatch(lic) if isinstance(lic, str) else None
    if isinstance(lic, str) and lic.startswith("original:") and not m:
        raise SpecError("record.music_license: original:careeros_music:<seed>, seed 1 to 18 digits")
    return {"date": date, "slug": slug, "stem": f"{date}-{slug}", "video_spec": spec,
            "seed": int(m.group(1)) if m else None}
