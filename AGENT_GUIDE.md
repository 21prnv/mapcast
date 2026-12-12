# Agent Guide for `mapcast`

## Core Layout Rule
- **Never cover the highlighted country/state border**: Whenever drawing a country or state border/highlight, place `titles`, `counters`, `captions`, `icons`, and `labels` in clear space (e.g., upper third `y: 0.14–0.25` for titles/counters, `y: 0.78–0.85` for captions, `y: 0.945` for `source`) so they do **not** overlap the highlighted geography.
- **Let exiting aircraft clear the country cleanly**: Whenever removing/despawning a `jet` (fighter, stealth jet, bomber, or aircraft) that was not shot down, extend its `path` so it crosses the entire target country and at least halfway into the next country (or well off-screen) before `in + dur` ends — never terminate a live aircraft mid-air over enemy/contested airspace where a viewer might assume it was shot down.

## Supported Overlays & Features
- `duration`: up to `600` seconds (10 minutes) for detailed multi-theater documentaries.
- `pov`: geometry is hard-locked at the resolver level to `'ind'` (official undivided India borders) regardless of prompt/JSON `pov` overrides, and Pakistani region queries exclude PoK/Gilgit-Baltistan.
- `disclaimer`: set `disclaimer: true` (or `{ title, text, footer, dur, color }`) to render a clean frosted-glass opening compliance/educational disclaimer slate at `t = 0..dur` (default `3.8s`, including `legal@wegenz.in` contact).
- `camera`: `{ "move": "keyframes", "keyframes": [{ "t": 0, "lon": 79, "lat": 24, "span": 42, "hold": 4 }, ...] }` for multi-angle zooms and regional flights across theaters.
- `callouts`: `[{ "at": [lon, lat], "title": "...", "sub": "...", "image": { "src": "path", "size": 38, "radius": 6 }, "dx": 95, "dy": -68, "color": "cyan", "in": 0, "out": 10 }]` anchored with pulsing map pins, leader lines, and optional embedded thumbnail images.
- `images`: `[{ "src": "path/to/photo.png", "at": [lon, lat], "dx": 110, "dy": -85, "width": 230, "radius": 10, "caption": "...", "credit": "Source: ...", "in": 0, "out": 10 }]` (or screen-placed via `"x"`, `"y"` in `0..1`; use `"radius": 999` for circular badges/portraits). Prefer native `images` over post-hoc `ffmpeg` when geo-anchored or timed, and reserve `ffmpeg` overlays strictly for permanent static corner logos.
- `timeline`: `{ "y": 0.15, "width": 0.72, "color": "#ff9933", "stops": [{ "t": 0, "label": "PHASE 1", "sub": "Event" }, ...] }` horizontal chronological progress bar synchronized to playback time.
- `war`: supports `missile`, `explosion`, `jet`, `unit`, `radar`, `arrow`, `frontline`, `zone`, `target`, `capture` (animated occupation sweep), `route` (crawling dashed supply/shipping corridor with optional moving `ship`/`plane`/`convoy` icon), `heatmap` (thermal conflict/density clusters via `points`), `airdrop` (paratrooper drops), and `blockade` (coastal sea barrier). Avoid `banner` and `hud` unless requested.
- `effects`: includes `grain` (`0..1` subtle film texture), `vignette`, `blur`, `grade`, `grid`, `borders`, `warGrade`.
- `titles`: `[{ text, x, y, size, color, glow, in, out }]`
- `counters`: `[{ value, from, decimals, prefix, suffix, before, after, x, y, size, glow, dur, in, out }]`
- `captions`: `[[start, end, "Sentence text"], ...]` (auto-chunked into 2–3 word subtitles)
- `source`: `"Source: ..."`
- `audio`: `"path/to/voiceover.mp3"` (muxed into `.mp4` via `ffmpeg`)
