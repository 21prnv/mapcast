# Agent Guide for `mapcast`

## Core Layout Rule
- **Never cover the highlighted country/state border**: Whenever drawing a country or state border/highlight, place `titles`, `counters`, `captions`, `icons`, and `labels` in clear space (e.g., upper third `y: 0.14–0.25` for titles/counters, `y: 0.78–0.85` for captions, `y: 0.945` for `source`) so they do **not** overlap the highlighted geography.

## Supported Overlays & Features
- `titles`: `[{ text, x, y, size, color, glow, in, out }]`
- `counters`: `[{ value, from, decimals, prefix, suffix, before, after, x, y, size, glow, dur, in, out }]`
- `captions`: `[[start, end, "Sentence text"], ...]` (auto-chunked into 2–3 word subtitles)
- `source`: `"Source: ..."`
- `audio`: `"path/to/voiceover.mp3"` (muxed into `.mp4` via `ffmpeg`)
