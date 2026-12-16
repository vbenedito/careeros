# Video render scripts

Short vertical videos for YouTube Shorts, TikTok and Instagram Reels, drawn with code (#275). Pillow draws each frame. ffmpeg encodes one H.264 file per scene and joins them without re-encoding.

The rules the videos follow are in [video formats](../../docs/marketing/video-formats.md) and the [launch kit](../../docs/marketing/launch-kit.md). This folder only implements them.

## Files

| File | What it is |
|---|---|
| `careeros_video.py` | Engine: colors from the dark tokens, Mona Sans, word animations (`slide`, `pop`, `wipe`), the bar chart, the `Sample data` chip, the logo, encoding and the checks |
| `careeros_bold.py` | Style B kit (#291): gradient background with a slow pan, big hook with a `primary` block, tiles, the label chip, the contrast pairs and the thumbnail check. Frame 0 is the cover |
| `careeros_music.py` | Original lo-fi music bed (80 BPM, Fmaj7–Em7–Dm7–Cmaj7), synthesized in code: no samples, no license, no cost (#277, product-owner decision 2026-11-25) |
| `v01_which_two_days.py` | Video 1, `2026-11-24-which-two-days` (launch kit section 3). Chosen style: `pop` |
| `v03_which_site.py` | Video 3, `2026-11-29-which-site-most` (pillar 1, idea 7), style B. Writes `<stem>.cover.jpg` next to the MP4 |
| `v02_restart_after_gap.py` | Video 2, `2026-11-26-restart-after-gap` (launch kit section 4), style `pop`. Text-only steps video with a 4-step track; end screen mark + name (pillar 2) |
| `careeros_drill.py` | Style D kit, drills (#311, video formats 2.7): code grid background, JetBrains Mono (`fonts/`, SIL OFL 1.1), array cells with pointers, code card, counters, 5-second countdown, check/cross badges, end card, and a shared `check`/`stills`/`render` CLI |
| `v12_million_or_20.py` … `v16_sliding_window.py` | Videos 12–16 (#311, style D): binary search race, find the bug, keyword → pattern sheet, two pointers, sliding window. Every step and count is computed and asserted |
| `v04_never_stores.py` | Video 4, `2026-12-01-never-stores` (pillar 3, idea 2), style B. Four tiles, facts from brand profile section 6 only |
| `careeros_voice.py`, `v17_narrated_two_pointers.py` | Narration pilot (#373): free English TTS voice (Kokoro-82M, Apache 2.0, via `kokoro-onnx`; model files `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the kokoro-onnx GitHub release `model-files-v1.0`, in `.cache/tts/` or `CAREEROS_TTS_DIR`), word-by-word captions and the music bed ducked far under the voice. `v17` is two pointers (v15 data) timed to the voice: `voice`, `stills`, `check`, `render`. Extra setup: `pip install kokoro-onnx soundfile`. A post with this voice adds "Made with AI" to its caption (brand profile §10) |

| `render.py` | The one shared script (PST-38): `check`, `stills`, `render` for any post record that has a `video_spec`. No script is written per video. See [Video spec](#video-spec-pst-38) |
| `video_spec.py`, `video_templates.py` | The Python validation of a `video_spec` (same rules as `VideoSpecSchema`) and the four templates (`two_pointers`, `sliding_window`, `keyword_sheet`, `binary_race`), drawn with `careeros_drill.py` |
| `fixtures/` | One test record per template, and `invalid-specs.json`: specs both validators must reject. `test_render.py` runs them |

The per-video scripts above are the older way (a record with a `render` field names one; they stay so old records can be rendered again). For a new post, write a `video_spec` instead. To add a *template*, add its fields to `VideoSpecSchema` (`packages/shared/src/posts.ts`), its rules to `video_spec.py`, a `build_*` function to `video_templates.py`, a fixture and invalid cases. To make a one-off video that no template covers, copy the closest script (`v01` for a chart, `v02` for steps), change the screens (`S`), the text blocks and the visual, and keep the engine. `render_video()` in the engine renders the scenes in parallel, joins them and adds the music.

## Video spec (PST-38)

A post record carries a `video_spec`: the video as plain data. One script draws any valid spec, so nobody writes a script per video. The schema is `VideoSpecSchema` in [`packages/shared/src/posts.ts`](../../packages/shared/src/posts.ts); the PR check (PST-09) fails an invalid one with the code `video-spec`, and `render.py` checks it again before it draws.

```json
"video_spec": {
  "template": "two_pointers",
  "hook": [{ "text": "Sum to 10.", "accent": false }, { "text": "No hash map.", "accent": true }],
  "nums": [1, 3, 4, 6, 8, 11],
  "target": 10
}
```

Rules for the whole record:

- A record has `render` **or** `video_spec`, never both. A record with neither uses a release asset that was uploaded already.
- With a `video_spec`, `music_license` is `original:careeros_music:<seed>`; the seed picks the music arrangement (P8).
- The file stem `<date>-<slug>` names the MP4. The video lasts 20 to 45 s (the template sets the time; `render.py check` stops when it does not fit).
- The spec holds only data: text from a short list of marks (letters, digits, spaces and `. , : ; ! ? ' " ( ) [ ] + - = * / < > % # & _`), no URL, no path, no code, no markup, no step list. The renderer computes every step (the pointer walk, the window, the halving) from the data. An unknown key or template fails.
- `hook` (all templates): 1 to 3 lines of 1 to 13 characters; `accent: true` puts the primary colour block on that line. Frame 0 is the cover and shows it.

| `template` | Fields | What it shows (same look as) |
|---|---|---|
| `two_pointers` | `nums`: 4 to 8 whole numbers 0 to 99, sorted, smallest first. `target`: 0 to 198; two numbers must add up to it, and the walk takes 3 to 8 steps | Pointers L and R walk a sorted array until the pair is found (`v15`) |
| `sliding_window` | `word`: 5 to 10 lowercase letters; it needs a repeated letter, and the best window is 2 letters or more and shorter than the word | The longest substring without repeats, one letter per step (`v16`) |
| `keyword_sheet` | `pairs`: 3 to 6 of `{ keyword` (1 to 22 characters), `pattern` (1 to 20 characters, each word at most 12) `}` | "If the problem says X, it usually means Y", one pair per beat, then all pairs on one sheet (`v14`) |
| `binary_race` | `size`: whole number 1000 to 10000000 | A loop against binary search on a sorted list of `size` numbers; the check counts are computed (`v12`) |

The "find the bug" format (`v13`) is not a template: it needs code on screen, and a spec holds no code.

The hook and the text have to fit the screen. The PR check cannot measure a font, so `render.py check` does (and `render` fails the same way): it exits 1 with `video_spec does not fit the screen`. Plain words fit; 13 wide capitals in one line do not.

```sh
cd scripts/video
python3 render.py check  --record fixtures/two-pointers.json            # spec, contrast, hook, safe box on every frame
python3 render.py check  --record <record> --every 10                                                 # quick: every 10th frame
python3 render.py stills --record <record> --out out/ [--times 0,5,12]                                # PNG frames
python3 render.py render --record <record> --out out/ [--music-seed N] [--no-music]                   # out/<date>-<slug>.mp4 (+ .cover.jpg)
python3 -m unittest -v test_render                                                                     # the PST-38 tests (about 2 minutes)
```

`--record` is the record JSON itself (`date`, `slug`, `video_spec`, `music_license` are read). The music seed is `--music-seed`, else the seed in `music_license`. Exit code 1 means the record or the spec is not valid, with the field in the message. The pictures are the same every run; the H.264 bytes are not (x264 threads), as with the per-video scripts.

The fixtures to copy from are in [`fixtures/`](fixtures/): one record per template.

## Narration (#375)

`render.py render` narrates every `video_spec` video (product owner, 2026-12-16, after the pilot #373). Each template gives one spoken line per scene, built from the spec data like its steps (`Built.lines` in `video_templates.py`); the last scene always says the end line of `narrate.py`. [`narrate.py`](narrate.py) speaks each line with the free voice of [`careeros_voice.py`](careeros_voice.py) (Kokoro-82M, Apache 2.0), makes each scene as long as its line (at least 55 % of the template time, PST-09 length 20 to 45 s) and time-warps the template's animation of that scene to fit. Captions show the line a few words at a time, the spoken word in `primary`, in a band at the bottom of the safe box; a caption that touches anything readable fails the render. The music bed stays under the voice (-24 dB, ducked). `--no-voice` renders a template as before #375.

`render` also writes `<stem>.narration.json` (scene times and estimated word times); `check` and `stills` take it with `--timing` to look at the narrated frames without the voice. A post with this voice has `ai_label: true` and "Made with AI" in its captions (brand profile §10, #375).

The voice needs `pip install kokoro-onnx==0.6.1 soundfile==0.14.0` and the two model files of the kokoro-onnx GitHub release [`model-files-v1.0`](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0), in `scripts/video/.cache/tts/` or the folder in `CAREEROS_TTS_DIR`:

| File | SHA-256 |
|---|---|
| `kokoro-v1.0.onnx` | `7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5` |
| `voices-v1.0.bin` | `bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d` |

The tests (`python3 -m unittest -v test_render`) need no model: they use a timing without the voice (`narrate.fake_timing`); one test renders with the voice when the files are there.

## Setup (once)

- Python 3.11 or later, ffmpeg, `rsvg-convert` (librsvg, for the logo SVG).
- `pip install Pillow fontTools brotli numpy scipy` (Pillow 10.1 or later with libraqm for tabular numbers; `brotli` lets fontTools read the woff2 font).

The script reads the font (`apps/web/public/fonts`, SIL OFL 1.1) and the dark mark (`docs/marketing/brand`) from the repo. It converts the font to TTF once, into `.cache/` (git-ignored).

## Use

```sh
cd scripts/video
python3 v01_which_two_days.py check                 # contrast + safe box, every frame
python3 v01_which_two_days.py stills --out out/     # stills at 1.2 s, 12.6 s, 29 s (--times to change)
python3 v01_which_two_days.py render --out out/     # out/2026-11-24-which-two-days.mp4, with music
python3 v01_which_two_days.py render --no-music     # silent audio track instead
python3 careeros_music.py --seconds 30 --seed 3 --out bed.wav   # music bed alone
```

`--style glide|pop|spotlight` picks one of the three styles shown to the product owner on 2026-11-24.

## Checks built in

- **Safe box.** Every readable element (text, chip, labels, values, bars, logo) records its resting position. A frame stops the run when one is outside x 80–900, y 250–1400 ([video formats](../../docs/marketing/video-formats.md) section 1.4). In-animations (a word popping in) can overshoot by a few pixels for about 0.1 s; that is not checked.
- **Contrast.** `check` measures the text and bar colors against the brightest background pixel in the safe box (gradient and grain included; the spotlight band too when the style has one): text at least 4.5:1, bars at least 3:1.
- **Hook and thumbnail (style B).** The hook is 110 px or more, at most 3 lines of 13 characters (`check_hook`), and its cap height is at least 15 px when the frame is shown 200 px wide (`check_thumbnail`).
- **Sample data.** The script asserts that the sample week adds up (400 minutes; Thu + Sat = 245).

## Output


1080 x 1920, 30 fps, H.264 at 10 Mbit/s, BT.709. Audio: the code-made music bed, normalised to -18 LUFS (peaks under -1.5 dBTP), stereo AAC 48 kHz; `--no-music` gives a silent track instead. A different `--music-seed` gives a different arrangement detail (same chords and tempo). The bed is original, so there is no license record, no Content ID match and no AI label. A failed or stopped render never leaves a finished-looking file: each part is written as `*.part.mp4`, renamed only when ffmpeg exits 0, and deleted when a frame fails.

Style B scripts also write `<stem>.cover.jpg` (1080 x 1920, frame 0) before the MP4, for Instagram's `cover_url`; a failed render removes it again. The render job (PST-34) keeps only the MP4 today; keeping and sending the cover is a pipeline change. `render.py` writes the same cover for every template. For a record with a `video_spec`, the render job (PST-34) runs `python3 render.py render --record <record.json> --out <dir> [--music-seed <seed>]` in this folder instead of `<render>.py render --out <dir>`; it still expects exactly one `<date>-<slug>.mp4` in `<dir>`.
