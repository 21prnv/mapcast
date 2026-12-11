# Agent Guide for `mapcast`

## Core Rules
1. **Indian Map**: `src/geo.js` enforces India official point-of-view borders (`ind`) by default so Kashmir & Ladakh are never clipped. Never switch back to clipped Neutral Earth borders.
2. **Never Cover Borders or Merge Assets**:
   - Keep `titles` (`y: 0.10–0.14`), `counters` (`y: 0.18–0.23`), `captions` (`y: 0.78`), and `source` (`y: 0.945`) clear of highlighted borders.
   - Never stack or merge multiple war units, jets, zones, or callout labels over the same coordinate at the same time; give each unit its own clean flight/ground lane and explicit `in`/`out` window.
3. **Clean Visuals**: Do not add `banner` headlines or `hud` recording icons unless explicitly requested.
4. **Tactical War Features (`src/page/war.js`)**:
   - `jet`: `fighter`, `bomber`, `drone`, `heli` (fast linear cruise `dur: 2.5–4s`, Mach shock cone, twin tail fins, intakes, nav lights).
   - `missile`: ballistic arc + dotted trajectory preview + `intercept` + `impact` explosion.
   - `radar`: sweeping green radar + physical SAM launcher & rotating dish machine at `at`.
   - `unit`: `ship` (bow wake + helipad), `sub`, `tank`, `artillery` (howitzer).
   - `explosion`: `air`, `nuke` (triple Mach shockwaves + mushroom cap), `scorch`, `shake`.
