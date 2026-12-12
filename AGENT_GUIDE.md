# Agent Guide for `mapcast`

## Core Layout Rule
- **Never cover the highlighted country/state border**: Whenever drawing a country or state border/highlight, place `titles`, `counters`, `captions`, `icons`, and `labels` in clear space (e.g., upper third `y: 0.14–0.25` for titles/counters, `y: 0.78–0.85` for captions, `y: 0.945` for `source`) so they do **not** overlap the highlighted geography.
- **Let exiting aircraft clear the country cleanly**: Whenever removing/despawning a `jet` (fighter, stealth jet, bomber, or aircraft) that was not shot down, extend its `path` so it crosses the entire target country and at least halfway into the next country (or well off-screen) before `in + dur` ends — never terminate a live aircraft mid-air over enemy/contested airspace where a viewer might assume it was shot down.

## Supported Overlays & Features
- `duration`: up to `600` seconds (10 minutes) for detailed multi-theater documentaries.
- `pov`: always set `"pov": "ind"` (default for India) so undivided Indian borders are preserved.
- `camera`: `{ "move": "keyframes", "keyframes": [{ "t": 0, "lon": 79, "lat": 24, "span": 42, "hold": 4 }, ...] }` for multi-angle zooms and regional flights across theaters.
- `callouts`: `[{ "at": [lon, lat], "title": "...", "sub": "...", "dx": 95, "dy": -68, "color": "cyan", "in": 0, "out": 10 }]` anchored with pulsing map pins and leader lines to keep labels separated from dense unit sprites.
- `war`: supports `missile` (with dotted `trajectory` & `intercept`), `explosion` (`nuke: true` shockwaves), `jet` (`fighter`, `bomber`, `drone`, `heli`), `unit` (`ship`, `tank`, `sub`, `artillery`), `radar` (with physical SAM dish), `arrow`, `frontline`, `zone`, `target`, `capture` (animated directional territory occupation sweep via `poly` or `at+r`, `dir`, `hatch`), `airdrop` (staggered descending parachutes over DZ), and `blockade` (animated maritime barrier line with sonar patrol buoys). Avoid `banner` and `hud` unless requested.
- `titles`: `[{ text, x, y, size, color, glow, in, out }]`
- `counters`: `[{ value, from, decimals, prefix, suffix, before, after, x, y, size, glow, dur, in, out }]`
- `captions`: `[[start, end, "Sentence text"], ...]` (auto-chunked into 2–3 word subtitles)
- `source`: `"Source: ..."`
- `audio`: `"path/to/voiceover.mp3"` (muxed into `.mp4` via `ffmpeg`)
