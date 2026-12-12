// mapcast war FX: missiles, explosions, fighter jets, bombers, drones, helicopters, ships, tanks,
// attack arrows, front lines, radar sweeps, target locks, no-fly zones, breaking-news banners, tactical HUD.
//
// Pure Canvas2D with no globals, so the same file runs inside the headless renderer (draw.js) and in the
// browser studio. Every event is anchored to the map: positions are [lon, lat] and are turned into screen
// pixels by the caller's `project([lon, lat]) -> [x, y] | null`.
//
// Event shape (all times in seconds): { type, in, dur, ...fields }. See `WAR_DOC` and schema.js.

export const WAR_TYPES = ['missile', 'explosion', 'jet', 'arrow', 'unit', 'radar', 'target', 'zone', 'frontline', 'banner', 'capture', 'airdrop', 'blockade', 'route', 'heatmap'];
export const JET_VARIANTS = ['fighter', 'bomber', 'drone', 'heli'];
export const UNIT_VARIANTS = ['ship', 'tank', 'sub', 'artillery'];

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const FONT = 'Montserrat, Inter, system-ui, sans-serif';

function rng(seed) {
  let s = (seed * 9301 + 49297) % 233280 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// ---------- expansion: turn convenience fields into concrete events ----------

const cache = new WeakMap();

/** Adds the events that other events imply (impact explosions, jet strikes, interceptors). Cached per input array. */
export function expandWar(events) {
  if (!Array.isArray(events)) return [];
  if (cache.has(events)) return cache.get(events);
  const out = [];
  events.forEach((raw, i) => {
    const e = { in: 0, ...raw, _seed: i + 1 };
    out.push(e);
    if (e.type === 'missile') {
      e.dur ||= 2;
      const cut = e.intercept ? clamp01(e.intercept.at ?? 0.6) : 1;
      e._cut = cut;
      if (e.intercept?.from) {
        const idur = e.intercept.dur ?? 1.1;
        const meet = e.in + cut * e.dur;
        const inter = { type: 'missile', in: Math.max(0, meet - idur), dur: Math.min(idur, meet), from: e.intercept.from, toMissile: { ev: e, u: cut }, color: e.intercept.color || '#4db8ff', arc: 0.12, size: 0.8, label: e.intercept.label, _seed: 100 + i, _interceptor: true, impact: false, _cut: 1 };
        out.push(inter);
        out.push({ type: 'explosion', in: meet, atMissile: { ev: e, u: cut }, size: 0.55, air: true, color: '#7fd0ff', _seed: 200 + i });
      } else if (e.impact !== false) {
        out.push({ type: 'explosion', in: e.in + e.dur, at: e.to, atMissile: e.toMissile, size: e.size ?? 1, color: e.color, scorch: e.scorch, _seed: 300 + i });
      }
    } else if (e.type === 'jet') {
      e.dur ||= 3.2;
      const strikes = e.strike ? (Array.isArray(e.strike) ? e.strike : [e.strike]) : [];
      strikes.forEach((s, k) => {
        const at = clamp01(s.at ?? 0.55);
        const m = { type: 'missile', in: e.in + at * e.dur, dur: s.dur ?? 1.3, fromJet: { ev: e, u: at }, to: s.to, color: s.color || '#ffae42', size: s.size ?? 0.8, arc: 0.05, label: s.label, _seed: 400 + i * 7 + k };
        out.push(m);
        out.push({ type: 'explosion', in: m.in + m.dur, at: s.to, size: m.size, color: m.color, _seed: 500 + i * 7 + k });
      });
    }
  });
  cache.set(events, out);
  return out;
}

// ---------- geometry helpers ----------

/** Catmull-Rom through screen points, densified. */
function smooth(pts, per = 10) {
  if (pts.length < 3) return pts;
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Arc-length sampler over a polyline. at(s) -> [x, y, angle]; s in pixels. */
function sampler(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1] || 1e-6;
  const pos = (s) => {
    s = Math.max(0, Math.min(total, s));
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const seg = cum[hi] - cum[lo] || 1e-6, f = (s - cum[lo]) / seg;
    return [lerp(pts[lo][0], pts[hi][0], f), lerp(pts[lo][1], pts[hi][1], f)];
  };
  const at = (s) => {
    const d = Math.max(4, total * 0.01);
    const a = pos(s - d), b = pos(s + d), p = pos(s);
    return [p[0], p[1], Math.atan2(b[1] - a[1], b[0] - a[0])];
  };
  return { total, at, pos };
}

function projectAll(list, project) {
  const out = [];
  for (const p of list || []) {
    const q = project(p);
    if (!q) return null;
    out.push(q);
  }
  return out.length >= 2 ? out : null;
}

function pathOf(ev, project) {
  const list = ev.path || (ev.from && ev.to ? [ev.from, ev.to] : null);
  const pts = projectAll(list, project);
  return pts ? smooth(pts) : null;
}

// Screen position of a missile at fraction u of its flight (ballistic arc over a straight line).
function missileGeom(ev, project, depth = 0) {
  if (depth > 3) return null;
  const a = ev.fromJet ? jetPos(ev.fromJet.ev, ev.fromJet.u, project) : project(ev.from);
  const b = ev.toMissile ? missilePos(ev.toMissile.ev, ev.toMissile.u, project, depth + 1) : project(ev.to);
  if (!a || !b) return null;
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const lift = dist * (ev.arc ?? 0.28);
  return { a, b, dist, lift };
}
const arcAt = (g, u) => [lerp(g.a[0], g.b[0], u), lerp(g.a[1], g.b[1], u) - 4 * g.lift * u * (1 - u)];
function missilePos(ev, u, project, depth = 0) {
  const g = missileGeom(ev, project, depth);
  return g ? arcAt(g, u) : null;
}
function jetPos(ev, u, project) {
  const pts = pathOf(ev, project);
  if (!pts) return null;
  const sm = sampler(pts);
  return sm.pos(u * sm.total);
}

function tag(ctx, text, x, y, color, a, U) {
  if (!text || a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = `700 ${15 * U}px ${FONT}`;
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 22 * U, h = 28 * U;
  ctx.fillStyle = 'rgba(6,10,18,0.78)';
  ctx.beginPath();
  ctx.roundRect(x, y - h / 2, w, h, 5 * U);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect(x, y - h / 2, 4 * U, h);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, x + 14 * U, y + 1 * U);
  ctx.restore();
}

const labelAlpha = (ev, t, hold = 1.6) => {
  const end = ev.out ?? (ev.in + (ev.dur || 0) + hold);
  return clamp01((t - ev.in) / 0.25) * clamp01((end - t) / 0.3);
};

const NAMED_RGB = {
  red: [239, 68, 68], crimson: [200, 16, 46], yellow: [250, 204, 21], gold: [245, 197, 24],
  orange: [255, 122, 47], saffron: [255, 153, 51], green: [34, 197, 94], emerald: [16, 185, 129],
  teal: [20, 184, 166], cyan: [0, 229, 255], blue: [59, 130, 246], navy: [30, 64, 175],
  purple: [168, 85, 247], pink: [236, 72, 153], white: [255, 255, 255], black: [15, 23, 42],
};
const colorCache = new Map();
function parseColor(c) {
  if (colorCache.has(c)) return colorCache.get(c);
  let out = [255, 255, 255];
  if (typeof c === 'string') {
    let h = c.trim();
    const named = NAMED_RGB[h.toLowerCase()];
    if (named) out = named;
    else {
      if (/^#[0-9a-f]{3}$/i.test(h)) h = '#' + [...h.slice(1)].map((x) => x + x).join('');
      if (/^#[0-9a-f]{6}/i.test(h)) out = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      else {
        const m = h.match(/rgba?\(([^)]+)\)/);
        if (m) out = m[1].split(',').slice(0, 3).map((v) => Math.round(parseFloat(v)));
      }
    }
  }
  colorCache.set(c, out);
  return out;
}
function rgba(color, a) {
  const c = parseColor(color);
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

// ---------- missiles ----------

function drawMissile(ctx, ev, t, U, project) {
  if (t < ev.in - 0.001) return;
  const g = missileGeom(ev, project);
  if (!g) return;
  const cut = ev._cut ?? 1;
  const trail = ev.trail ?? 0.55;
  const uHead = Math.min(cut, clamp01((t - ev.in) / ev.dur));
  const uTail = Math.min(uHead, clamp01((t - ev.in - trail) / ev.dur));
  const col = ev.color || '#ff6a2b';
  const flying = t - ev.in < ev.dur * cut;
  const sz = (ev.size ?? 1) * U;
  if (!(uTail < uHead - 1e-4 || flying)) return;

  // Launch flash.
  const age = t - ev.in;
  if (age < 0.7) {
    const p = age / 0.7;
    const [x, y] = g.a;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r = (26 + 40 * easeOut(p)) * sz;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,240,200,${0.9 * (1 - p)})`);
    gr.addColorStop(0.4, `rgba(255,140,40,${0.5 * (1 - p)})`);
    gr.addColorStop(1, 'rgba(255,80,0,0)');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  const N = 30;
  // Predicted ballistic trajectory preview arc (dashed path from launch to target/intercept)
  if (ev.trajectory !== false) {
    ctx.save();
    ctx.setLineDash([7 * sz, 7 * sz]);
    ctx.lineDashOffset = -t * 28 * sz;
    ctx.strokeStyle = rgba(col, ev._interceptor ? 0.38 : 0.42);
    ctx.lineWidth = 2.0 * sz;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const p = arcAt(g, (i / N) * cut);
      i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    if (!ev._interceptor && cut === 1 && flying) {
      ctx.strokeStyle = rgba(col, 0.55);
      ctx.lineWidth = 1.6 * sz;
      ctx.beginPath(); ctx.arc(g.b[0], g.b[1], 10 * sz, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
  const smokeTail = Math.max(0, uHead - (uHead - uTail) * 2.4);
  const draw = (from, to, width, style, alphaPow, comp) => {
    ctx.save();
    ctx.globalCompositeOperation = comp;
    ctx.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const f0 = i / N, f1 = (i + 1) / N;
      const p0 = arcAt(g, lerp(from, to, f0)), p1 = arcAt(g, lerp(from, to, f1));
      ctx.strokeStyle = style(f1 ** alphaPow);
      ctx.lineWidth = Math.max(0.5, width * (0.25 + 0.75 * f1));
      ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
    }
    ctx.restore();
  };
  if (!ev._interceptor) draw(smokeTail, uHead, 11 * sz, (a) => `rgba(220,220,225,${0.16 * a})`, 1.2, 'source-over');
  draw(uTail, uHead, 16 * sz, (a) => rgba(col, 0.22 * a), 1.4, 'lighter');
  draw(uTail, uHead, 5.5 * sz, (a) => `rgba(255,${Math.round(190 + 60 * a)},${Math.round(120 + 100 * a)},${a})`, 1.1, 'lighter');

  if (flying) {
    const [x, y] = arcAt(g, uHead);
    const [x0, y0] = arcAt(g, Math.max(0, uHead - 0.01));
    const ang = Math.atan2(y - y0, x - x0);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.globalCompositeOperation = 'lighter';
    const fl = (16 + Math.sin(t * 60) * 4) * sz;
    const fg = ctx.createRadialGradient(-6 * sz, 0, 0, -6 * sz, 0, fl);
    fg.addColorStop(0, 'rgba(255,255,230,0.95)'); fg.addColorStop(0.4, rgba(col, 0.7)); fg.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.arc(-6 * sz, 0, fl, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#e8edf3';
    ctx.fillRect(-10 * sz, -2.4 * sz, 20 * sz, 4.8 * sz);
    ctx.fillStyle = '#ff4b3a';
    ctx.beginPath(); ctx.moveTo(10 * sz, -2.4 * sz); ctx.lineTo(16 * sz, 0); ctx.lineTo(10 * sz, 2.4 * sz); ctx.fill();
    ctx.fillStyle = '#9aa6b4';
    ctx.beginPath(); ctx.moveTo(-10 * sz, -2.4 * sz); ctx.lineTo(-14 * sz, -6.5 * sz); ctx.lineTo(-6 * sz, -2.4 * sz); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-10 * sz, 2.4 * sz); ctx.lineTo(-14 * sz, 6.5 * sz); ctx.lineTo(-6 * sz, 2.4 * sz); ctx.fill();
    ctx.restore();
    if (ev.label) tag(ctx, ev.label, x + 18 * U, y - 18 * U, col, labelAlpha(ev, t, 0.3), U);
  }
}

// ---------- explosions ----------

function drawExplosion(ctx, ev, t, U, project) {
  const age = t - ev.in;
  if (age < 0) return;
  const pos = ev.atMissile ? missilePos(ev.atMissile.ev, ev.atMissile.u, project) : project(ev.at);
  if (!pos) return;
  const [x, y] = pos;
  const size = ev.size ?? 1;
  const R = 90 * U * size;
  const life = 2.3 * size ** 0.3;
  const col = ev.color || '#ff8a2a';
  const rand = rng(ev._seed || 1);

  if (!ev.air && ev.scorch !== false) {
    const scorchFade = ev.out != null ? clamp01((ev.out - t) / 0.6) : clamp01((life * 5.5 - age) / (life * 2.2));
    if (scorchFade > 0.005) {
      ctx.save();
      const a = clamp01(age / 0.5) * 0.55 * scorchFade;
      const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.62);
      g.addColorStop(0, `rgba(10,6,4,${a})`); g.addColorStop(0.65, `rgba(20,12,6,${a * 0.6})`); g.addColorStop(1, 'rgba(20,12,6,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, y, R * 0.62, R * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  if (age > life * 2.6) return;

  // Smoke
  const sp = clamp01(age / (life * 2.4));
  ctx.save();
  for (let i = 0; i < 9; i++) {
    const ang = rand() * Math.PI * 2, d = rand() * R * 0.45, rr = R * (0.3 + rand() * 0.35);
    const sx = x + Math.cos(ang) * d, sy = y + Math.sin(ang) * d * 0.6 - age * R * (0.1 + rand() * 0.14);
    const r = rr * (0.5 + 0.9 * easeOut(sp));
    const a = 0.34 * Math.sin(Math.PI * Math.min(1, sp * 1.1)) ** 0.8 * (ev.air ? 0.6 : 1);
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    g.addColorStop(0, `rgba(48,46,48,${a})`); g.addColorStop(1, 'rgba(48,46,48,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // Fireball
  const fp = clamp01(age / (life * 0.7));
  if (fp < 1) {
    const r = R * 0.62 * (0.25 + 0.75 * easeOut(fp));
    const a = 1 - fp * fp;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,235,${a})`); g.addColorStop(0.25, `rgba(255,214,110,${a * 0.95})`);
    g.addColorStop(0.55, rgba(col, a * 0.8)); g.addColorStop(1, 'rgba(160,30,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // Initial white flash
  if (age < 0.22) {
    const a = 1 - age / 0.22, r = R * (0.5 + age * 3);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // Shock rings (extra Mach-stem ring for nuke)
  const rings = ev.nuke ? [[0, 2.8, 7], [0.1, 2.0, 5], [0.22, 1.4, 3]] : [[0, 1.9, 5], [0.12, 1.35, 3]];
  for (const [delay, mult, lw] of rings) {
    const p = clamp01((age - delay) / (life * (ev.nuke ? 0.95 : 0.65)));
    if (p <= 0 || p >= 1) continue;
    ctx.strokeStyle = `rgba(255,${Math.round(220 - 80 * p)},${Math.round(170 - 100 * p)},${(1 - p) * 0.85})`;
    ctx.lineWidth = lerp(lw, 0.8, p) * U;
    ctx.beginPath(); ctx.ellipse(x, y, R * mult * easeOut(p), R * mult * easeOut(p) * 0.82, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (ev.nuke && age < life * 2.2) {
    const mp = clamp01(age / (life * 2.0));
    const capY = y - R * 0.9 * easeOut(mp), capR = R * (0.45 + 0.65 * easeOut(mp));
    const ma = 0.75 * Math.sin(Math.PI * Math.min(1, mp * 1.05));
    ctx.fillStyle = `rgba(255,140,40,${ma * 0.45})`;
    ctx.beginPath(); ctx.ellipse(x, capY, capR, capR * 0.62, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Sparks / debris
  const n = ev.air ? 22 : 42;
  for (let i = 0; i < n; i++) {
    const ang = rand() * Math.PI * 2, v = (0.4 + rand() * 1.4) * R * 2.0, hot = rand(), lwr = 1 + rand() * 1.8;
    const disp = (a) => (v * (1 - Math.exp(-a * 3.2))) / 3.2;
    const g = R * 0.9;
    const px = (a) => x + Math.cos(ang) * disp(a);
    const py = (a) => y + Math.sin(ang) * disp(a) * 0.8 + 0.5 * g * a * a;
    const fade = clamp01(1 - age / (life * 0.85));
    if (fade <= 0) continue;
    ctx.strokeStyle = hot > 0.6 ? `rgba(255,240,190,${fade})` : `rgba(255,${Math.round(110 + hot * 120)},40,${fade})`;
    ctx.lineWidth = lwr * U;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(px(Math.max(0, age - 0.05)), py(Math.max(0, age - 0.05))); ctx.lineTo(px(age), py(age)); ctx.stroke();
  }
  ctx.restore();
  if (ev.label) tag(ctx, ev.label, x + R * 0.55, y - R * 0.55, col, labelAlpha(ev, t, 2), U);
}

// ---------- aircraft ----------

const mirror = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [x, -y])];
const SHAPES = {
  fighter: mirror([[50, 0], [40, 3], [28, 5], [20, 9], [2, 26], [-12, 40], [-22, 40], [-22, 14], [-30, 12], [-38, 24], [-46, 24], [-46, 6], [-52, 5], [-52, 0]]),
  bomber: mirror([[44, 0], [26, 7], [-4, 52], [-14, 52], [-18, 32], [-26, 36], [-30, 14], [-40, 0]]),
  drone: mirror([[34, 0], [26, 3], [10, 3], [8, 52], [2, 52], [0, 3], [-28, 3], [-32, 14], [-36, 14], [-36, 0]]),
};

function shadePoly(ctx, poly, color) {
  ctx.beginPath();
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -50, 0, 50);
  const c = parseColor(color);
  g.addColorStop(0, `rgb(${c[0] * 0.55 | 0},${c[1] * 0.55 | 0},${c[2] * 0.55 | 0})`);
  g.addColorStop(0.5, `rgb(${Math.min(255, c[0] * 1.15) | 0},${Math.min(255, c[1] * 1.15) | 0},${Math.min(255, c[2] * 1.15) | 0})`);
  g.addColorStop(1, `rgb(${c[0] * 0.5 | 0},${c[1] * 0.5 | 0},${c[2] * 0.5 | 0})`);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

/** One aircraft in local space (nose towards +x), scaled so it is `L` pixels long. */
function drawAircraft(ctx, variant, L, color, t, roll, seed) {
  ctx.save();
  const s = L / 100;
  ctx.scale(s, s * Math.cos(roll));
  if (variant === 'heli') {
    ctx.fillStyle = '#2a3038';
    ctx.fillRect(-46, -1.6, 40, 3.2);
    ctx.beginPath(); ctx.moveTo(-46, 0); ctx.lineTo(-54, -9); ctx.lineTo(-50, -9); ctx.lineTo(-42, 0); ctx.fill();
    ctx.fillStyle = '#3c444f'; ctx.fillRect(-6, -15, 5, 30); // weapon stub wings
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(0, 0, 26, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = 'rgba(90,170,255,0.85)';
    ctx.beginPath(); ctx.ellipse(14, 0, 9, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.globalAlpha = 0.22; ctx.fillStyle = '#cfd8e3';
    ctx.beginPath(); ctx.arc(0, 0, 58, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.85; ctx.strokeStyle = '#1a1f26'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.rotate(t * 28 + seed);
    for (let k = 0; k < 2; k++) { ctx.beginPath(); ctx.moveTo(-58, 0); ctx.lineTo(58, 0); ctx.stroke(); ctx.rotate(Math.PI / 2); }
    ctx.restore();
    ctx.restore();
    return;
  }
  const poly = SHAPES[variant] || SHAPES.fighter;
  // Afterburner with Mach shock diamonds
  const flick = 0.8 + Math.sin(t * 70 + seed * 3) * 0.2 + Math.sin(t * 31) * 0.1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const tailX = variant === 'bomber' ? -38 : variant === 'drone' ? -36 : -52;
  const offs = variant === 'fighter' || variant === 'bomber' ? [-3.5, 3.5] : [0];
  for (const oy of offs) {
    const len = (variant === 'drone' ? 10 : 38) * flick;
    const g = ctx.createLinearGradient(tailX, 0, tailX - len, 0);
    g.addColorStop(0, 'rgba(200,235,255,0.98)'); g.addColorStop(0.35, 'rgba(255,175,65,0.8)'); g.addColorStop(1, 'rgba(255,90,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(tailX, oy - 2.8); ctx.lineTo(tailX - len, oy); ctx.lineTo(tailX, oy + 2.8); ctx.fill();
    if (variant === 'fighter') {
      ctx.fillStyle = 'rgba(220,245,255,0.8)';
      for (const d of [0.28, 0.56]) { ctx.beginPath(); ctx.ellipse(tailX - len * d, oy, 2.5, 1.2, 0, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  ctx.restore();
  shadePoly(ctx, poly, color);
  // Metallic spine highlight, intakes, twin tail fins & canopy
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath(); ctx.ellipse(4, 0, 34, 3.6, 0, 0, Math.PI * 2); ctx.fill();
  if (variant === 'fighter') {
    ctx.fillStyle = '#1d242c';
    ctx.fillRect(10, -8.5, 10, 3.2); ctx.fillRect(10, 5.3, 10, 3.2); // twin intakes
    ctx.fillStyle = 'rgba(30,38,48,0.85)';
    ctx.beginPath(); ctx.moveTo(-28, -9); ctx.lineTo(-46, -15); ctx.lineTo(-42, -8); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-28, 9); ctx.lineTo(-46, 15); ctx.lineTo(-42, 8); ctx.closePath(); ctx.fill(); // twin vertical tail fins
    // Supersonic nose vapor cone
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(220,242,255,0.32)'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(28, 0, 26, -0.85, 0.85); ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(70,150,255,0.92)';
  ctx.beginPath(); ctx.ellipse(variant === 'bomber' ? 14 : 24, 0, variant === 'bomber' ? 7 : 9.5, 2.9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.36)'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-40, 0);
  if (variant === 'fighter') { ctx.moveTo(2, 26); ctx.lineTo(-16, 12); ctx.moveTo(2, -26); ctx.lineTo(-16, -12); }
  ctx.stroke();
  if (variant === 'fighter' || variant === 'bomber') {
    const wy = variant === 'bomber' ? 50 : 38, wx = variant === 'bomber' ? -9 : -17;
    ctx.fillStyle = 'rgba(255,60,60,0.9)'; ctx.beginPath(); ctx.arc(wx, -wy, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(60,255,110,0.9)'; ctx.beginPath(); ctx.arc(wx, wy, 1.7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawJet(ctx, ev, t, U, project) {
  if (t < ev.in) return;
  const pts = pathOf(ev, project);
  if (!pts) return;
  const sm = sampler(pts);
  const variant = ev.variant || 'fighter';
  const count = Math.max(1, Math.min(9, ev.count ?? 1));
  const L = 100 * U * (ev.size ?? 1) * (variant === 'bomber' ? 1.5 : variant === 'drone' ? 0.8 : 1);
  const p = clamp01((t - ev.in) / ev.dur);
  const fadeOut = clamp01(1 - (t - ev.in - ev.dur) / 0.5);
  if (fadeOut <= 0) return;
  const s = p * sm.total;
  const color = ev.color || (variant === 'bomber' ? '#6c7686' : variant === 'drone' ? '#c9ced6' : '#aab6c6');
  const contrail = ev.contrail !== false && variant !== 'heli';
  const spacing = L * 0.95;

  ctx.save();
  ctx.globalAlpha = fadeOut;
  const jets = [];
  for (let i = 0; i < count; i++) {
    const k = Math.ceil(i / 2), side = i === 0 ? 0 : i % 2 ? -1 : 1;
    const si = Math.max(0, s - k * spacing);
    const [x, y, ang] = sm.at(si);
    const lat = side * k * L * 0.75;
    jets.push({ x: x - Math.sin(ang) * lat, y: y + Math.cos(ang) * lat, ang, si, lat, i });
  }
  if (contrail) {
    const trailLen = Math.min(sm.total * 0.5, L * 6);
    for (const j of jets) {
      const N = 26;
      ctx.save();
      ctx.lineCap = 'round';
      for (let n = 0; n < N; n++) {
        const f0 = n / N, f1 = (n + 1) / N; // 0 = old, 1 = at the aircraft
        const s0 = j.si - trailLen * (1 - f0), s1 = j.si - trailLen * (1 - f1);
        if (s1 <= 0) continue;
        const a0 = sm.at(Math.max(0, s0)), a1 = sm.at(Math.max(0, s1));
        const o0 = [a0[0] - Math.sin(a0[2]) * j.lat, a0[1] + Math.cos(a0[2]) * j.lat];
        const o1 = [a1[0] - Math.sin(a1[2]) * j.lat, a1[1] + Math.cos(a1[2]) * j.lat];
        const age = 1 - f1;
        ctx.strokeStyle = `rgba(255,255,255,${0.62 * f1 ** 1.3})`;
        ctx.lineWidth = (2.2 + age * 9) * U * (ev.size ?? 1) * 0.8;
        ctx.beginPath(); ctx.moveTo(o0[0], o0[1]); ctx.lineTo(o1[0], o1[1]); ctx.stroke();
      }
      ctx.restore();
    }
  }
  for (const j of jets) {
    const a2 = sm.at(Math.min(sm.total, j.si + L * 0.6))[2];
    const a1 = sm.at(Math.max(0, j.si - L * 0.6))[2];
    let turn = a2 - a1;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    const roll = Math.max(-0.7, Math.min(0.7, turn * 2.5));
    // Ground shadow to sell altitude.
    ctx.save();
    ctx.translate(j.x + L * 0.28, j.y + L * 0.42); ctx.rotate(j.ang);
    ctx.globalAlpha = 0.26 * fadeOut;
    ctx.fillStyle = '#000';
    ctx.scale(L / 100, (L / 100) * 0.9);
    ctx.beginPath();
    (SHAPES[variant] || SHAPES.fighter).forEach(([px, py], n) => (n ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(j.x, j.y); ctx.rotate(j.ang);
    drawAircraft(ctx, variant, L, color, t, roll, j.i);
    ctx.restore();
  }
  ctx.restore();
  if (ev.label && jets[0]) tag(ctx, ev.label, jets[0].x + L * 0.6, jets[0].y - L * 0.7, '#8ecbff', labelAlpha(ev, t, 0.2) * fadeOut, U);
}

// ---------- ground and sea units ----------

function drawUnit(ctx, ev, t, U, project) {
  if (t < ev.in || (ev.out != null && t > ev.out + 0.4)) return;
  const pts = pathOf(ev, project);
  if (!pts) return;
  const sm = sampler(pts);
  const variant = ev.variant || 'ship';
  const p = easeInOut(clamp01((t - ev.in) / (ev.dur || 5)));
  const s = p * sm.total;
  const [x, y, ang] = sm.at(s);
  const L = 62 * U * (ev.size ?? 1);
  const accent = ev.color || '#4db8ff';
  const a = clamp01((t - ev.in) / 0.3) * (ev.out != null ? clamp01((ev.out - t) / 0.35) : 1);
  if (a <= 0.005) return;
  ctx.save();
  ctx.globalAlpha = a;
  const moving = p > 0.001 && p < 0.999;
  if (variant !== 'tank' && variant !== 'artillery' || moving) {
    const N = 20, len = Math.min(s, L * 4.5);
    ctx.lineCap = 'round';
    for (let n = 0; n < N; n++) {
      const f0 = n / N, f1 = (n + 1) / N;
      if (s - len * (1 - f1) < 0) continue;
      const q0 = sm.at(s - len * (1 - f0)), q1 = sm.at(s - len * (1 - f1));
      ctx.strokeStyle = (variant === 'tank' || variant === 'artillery') ? `rgba(150,125,90,${0.28 * f1})` : `rgba(255,255,255,${(variant === 'sub' ? 0.16 : 0.4) * f1})`;
      ctx.lineWidth = ((variant === 'tank' || variant === 'artillery') ? 3 : 2 + (1 - f1) * 7) * U;
      ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.stroke();
    }
  }
  ctx.translate(x, y); ctx.rotate(ang);
  ctx.strokeStyle = accent; ctx.lineWidth = 2.2 * U; ctx.shadowColor = accent; ctx.shadowBlur = 10 * U; ctx.globalAlpha = a * 0.9;
  ctx.beginPath(); ctx.ellipse(0, 0, L * 0.62, L * 0.28, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.shadowBlur = 0; ctx.globalAlpha = a;
  const k = L / 62;
  ctx.scale(k, k);
  if (variant === 'ship') {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(31, 0); ctx.lineTo(-22, -16); ctx.moveTo(31, 0); ctx.lineTo(-22, 16); ctx.stroke(); // bow wake
    ctx.fillStyle = '#5b6674';
    ctx.beginPath(); ctx.moveTo(31, 0); ctx.lineTo(20, 7); ctx.lineTo(-27, 7); ctx.lineTo(-31, 4); ctx.lineTo(-31, -4); ctx.lineTo(-27, -7); ctx.lineTo(20, -7); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.9; ctx.stroke();
    ctx.fillStyle = '#7f8b9a'; ctx.fillRect(-14, -4.2, 16, 8.4);
    ctx.fillStyle = '#434c58'; ctx.fillRect(-6, -2.6, 7, 5.2);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(-22, 0, 4.2, 0, Math.PI * 2); ctx.stroke(); // helipad
    ctx.beginPath(); ctx.arc(14, 0, 3.2, 0, Math.PI * 2); ctx.fillStyle = '#3a424d'; ctx.fill();
    ctx.strokeStyle = '#2d343d'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(24, 0); ctx.stroke();
    ctx.fillStyle = accent; ctx.fillRect(-26, -1.2, 8, 2.4);
  } else if (variant === 'sub') {
    ctx.fillStyle = '#1b2129';
    ctx.beginPath(); ctx.ellipse(0, 0, 32, 5.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b333e'; ctx.fillRect(-4, -3, 12, 6);
  } else if (variant === 'artillery') {
    ctx.fillStyle = '#302b22'; ctx.fillRect(-20, -12, 40, 4.5); ctx.fillRect(-20, 7.5, 40, 4.5);
    ctx.fillStyle = '#c2a878'; ctx.beginPath(); ctx.roundRect(-19, -8.5, 38, 17, 3); ctx.fill();
    ctx.fillStyle = '#9c8459'; ctx.beginPath(); ctx.roundRect(-17, -6.5, 18, 13, 2); ctx.fill(); // rear turret
    ctx.strokeStyle = '#6f5b3a'; ctx.lineWidth = 3.2; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(36, 0); ctx.stroke();
    ctx.fillStyle = '#57462a'; ctx.fillRect(34, -2.2, 4, 4.4); // muzzle brake
    ctx.fillStyle = accent; ctx.fillRect(-15, -2, 4, 4);
  } else {
    ctx.fillStyle = '#2b2f26'; ctx.fillRect(-20, -13, 40, 5); ctx.fillRect(-20, 8, 40, 5);
    ctx.fillStyle = '#5d6b46'; ctx.beginPath(); ctx.roundRect(-19, -9, 38, 18, 3); ctx.fill();
    ctx.fillStyle = '#4b5838'; ctx.beginPath(); ctx.arc(-1, 0, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3a442c'; ctx.lineWidth = 3; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(30, 0); ctx.stroke();
    ctx.fillStyle = accent; ctx.fillRect(-16, -2, 4, 4);
  }
  ctx.restore();
  if (ev.label) tag(ctx, ev.label, x + L * 0.6, y - L * 0.55, accent, a * (ev.out ? clamp01((ev.out - t) / 0.3) : 1), U);
}

// ---------- arrows, front lines, zones ----------

function drawArrow(ctx, ev, t, U, project) {
  if (t < ev.in) return;
  const pts = pathOf(ev, project);
  if (!pts) return;
  const sm = sampler(pts);
  const col = ev.color || '#ff3b30';
  const prog = easeInOut(clamp01((t - ev.in) / (ev.dur || 2)));
  const outA = ev.out ? clamp01((ev.out - t) / 0.4) : 1;
  const len = sm.total * prog;
  if (len < 2 || outA <= 0) return;
  const w = (ev.width ?? 15) * U;
  const N = Math.max(8, Math.ceil(len / (6 * U)));
  const line = () => {
    ctx.beginPath();
    for (let i = 0; i <= N; i++) { const [x, y] = sm.pos((len * i) / N); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
  };
  ctx.save();
  ctx.globalAlpha = outA;
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  const pulse = 0.75 + 0.25 * Math.sin(t * 4);
  ctx.shadowColor = col; ctx.shadowBlur = 24 * U * pulse;
  ctx.strokeStyle = rgba(col, 0.28); ctx.lineWidth = w * 1.9; line(); ctx.stroke();
  ctx.shadowBlur = 12 * U;
  ctx.strokeStyle = rgba(col, 0.92); ctx.lineWidth = w; line(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.setLineDash([w * 0.9, w * 1.3]); ctx.lineDashOffset = -t * w * 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = w * 0.28; line(); ctx.stroke();
  ctx.setLineDash([]);
  const [hx, hy, ha] = sm.at(len);
  ctx.save();
  ctx.translate(hx, hy); ctx.rotate(ha);
  ctx.shadowColor = col; ctx.shadowBlur = 20 * U;
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.moveTo(w * 1.9, 0); ctx.lineTo(-w * 0.5, -w * 1.35); ctx.lineTo(-w * 0.1, 0); ctx.lineTo(-w * 0.5, w * 1.35); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  if (ev.label) {
    const [mx, my] = sm.pos(sm.total * 0.5 * Math.min(1, prog * 2));
    tag(ctx, ev.label, mx + w, my - w * 1.8, col, labelAlpha(ev, t, 2.5), U);
  }
}

function drawFrontline(ctx, ev, t, U, project) {
  if (t < ev.in) return;
  const pts = pathOf(ev, project);
  if (!pts) return;
  const sm = sampler(pts);
  const col = ev.color || '#ff3b30';
  const prog = easeOut(clamp01((t - ev.in) / (ev.dur || 2)));
  const outA = ev.out ? clamp01((ev.out - t) / 0.4) : 1;
  const len = sm.total * prog;
  if (len < 2) return;
  ctx.save();
  ctx.globalAlpha = outA;
  ctx.shadowColor = col; ctx.shadowBlur = 14 * U;
  ctx.strokeStyle = col; ctx.lineWidth = 4 * U; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  const N = Math.max(6, Math.ceil(len / (6 * U)));
  for (let i = 0; i <= N; i++) { const [x, y] = sm.pos((len * i) / N); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
  ctx.stroke();
  ctx.shadowBlur = 0;
  const gap = 34 * U, side = ev.side === 'left' ? -1 : 1;
  const off = (t * 22 * U) % gap;
  ctx.fillStyle = col;
  for (let s = off; s < len; s += gap) {
    const [x, y, a] = sm.at(s);
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(-8 * U, 0); ctx.lineTo(8 * U, 0); ctx.lineTo(0, side * 16 * U); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  if (ev.label) { const [mx, my] = sm.pos(sm.total / 2); tag(ctx, ev.label, mx + 16 * U, my - 24 * U, col, labelAlpha(ev, t, 3), U); }
}

const hatchByCtx = new WeakMap();
function hatchPattern(ctx, color) {
  let byColor = hatchByCtx.get(ctx);
  if (!byColor) { byColor = new Map(); hatchByCtx.set(ctx, byColor); }
  if (byColor.has(color)) return byColor.get(color);
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(24, 24) : Object.assign(document.createElement('canvas'), { width: 24, height: 24 });
  const g = c.getContext('2d');
  g.strokeStyle = color; g.lineWidth = 3;
  g.beginPath(); g.moveTo(-4, 28); g.lineTo(28, -4); g.moveTo(-4, 4); g.lineTo(4, -4); g.moveTo(20, 28); g.lineTo(28, 20); g.stroke();
  const pat = ctx.createPattern(c, 'repeat');
  byColor.set(color, pat);
  return pat;
}

function zonePoints(ev, project) {
  if (ev.poly) return projectAll(ev.poly, project);
  if (!ev.at) return null;
  const r = ev.r ?? 2;
  const out = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const q = project([ev.at[0] + (r * Math.cos(a)) / Math.max(0.2, Math.cos((ev.at[1] * Math.PI) / 180)), Math.max(-84, Math.min(84, ev.at[1] + r * Math.sin(a)))]);
    if (!q) return null;
    out.push(q);
  }
  return out;
}

function drawZone(ctx, ev, t, U, project) {
  if (t < ev.in) return;
  const pts = zonePoints(ev, project);
  if (!pts) return;
  const col = ev.color || '#ff3b30';
  const a = clamp01((t - ev.in) / 0.5) * (ev.out ? clamp01((ev.out - t) / 0.4) : 1);
  const pulse = 0.7 + 0.3 * Math.sin(t * 3.2);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = rgba(col, 0.1 + 0.08 * pulse); ctx.fill();
  ctx.save(); ctx.clip(); ctx.globalAlpha = a * 0.28 * pulse; ctx.fillStyle = hatchPattern(ctx, col); ctx.translate((t * 12) % 24, 0); ctx.fillRect(-24, -24, 8192, 8192); ctx.restore();
  ctx.setLineDash([14 * U, 9 * U]); ctx.lineDashOffset = -t * 30 * U;
  ctx.strokeStyle = col; ctx.lineWidth = 3 * U; ctx.shadowColor = col; ctx.shadowBlur = 12 * U; ctx.stroke();
  ctx.restore();
  if (ev.label) {
    let cx = 0, cy = 0; pts.forEach(([x, y]) => { cx += x; cy += y; });
    tag(ctx, ev.label, cx / pts.length - 40 * U, cy / pts.length, col, a, U);
  }
}

// ---------- animated capture sweep, airdrop, naval blockade ----------

function drawCapture(ctx, ev, t, U, project) {
  if (t < ev.in) return;
  if (ev.out && t > ev.out + 0.5) return;
  const pts = zonePoints(ev, project);
  if (!pts || pts.length < 3) return;
  const col = ev.color || '#ff3b30';
  const dur = ev.dur || 2.5;
  const p = easeInOut(clamp01((t - ev.in) / dur));
  const fade = clamp01((t - ev.in) / 0.2) * (ev.out ? clamp01((ev.out - t) / 0.45) : 1);
  if (fade <= 0.005 || p <= 0.005) return;

  const rad = ((ev.dir ?? 0) * Math.PI) / 180;
  const ux = Math.cos(rad), uy = Math.sin(rad);
  let minP = Infinity, maxP = -Infinity, minN = Infinity, maxN = -Infinity;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let cx = 0, cy = 0;
  for (const [x, y] of pts) {
    const pr = x * ux + y * uy;
    const nr = -x * uy + y * ux;
    if (pr < minP) minP = pr; if (pr > maxP) maxP = pr;
    if (nr < minN) minN = nr; if (nr > maxN) maxN = nr;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    cx += x; cy += y;
  }
  cx /= pts.length; cy /= pts.length;
  const front = lerp(minP, maxP, p);
  const back = minP - 120;
  const halfN = Math.max(maxN - minN, 200) * 0.5 + 120;
  const midN = (minN + maxN) * 0.5;
  const clipHalf = [
    [back * ux - (midN - halfN) * uy, back * uy + (midN - halfN) * ux],
    [front * ux - (midN - halfN) * uy, front * uy + (midN - halfN) * ux],
    [front * ux - (midN + halfN) * uy, front * uy + (midN + halfN) * ux],
    [back * ux - (midN + halfN) * uy, back * uy + (midN + halfN) * ux],
  ];

  ctx.save();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();

  ctx.save();
  ctx.beginPath();
  clipHalf.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();

  const pulse = 0.85 + 0.15 * Math.sin(t * 2.8);
  ctx.globalAlpha = fade;
  ctx.fillStyle = rgba(col, 0.25 * pulse);
  ctx.fillRect(minX - 20, minY - 20, maxX - minX + 40, maxY - minY + 40);
  if (ev.hatch !== false) {
    ctx.globalAlpha = fade * 0.42;
    ctx.fillStyle = hatchPattern(ctx, col);
    ctx.fillRect(minX - 20, minY - 20, maxX - minX + 40, maxY - minY + 40);
  }
  ctx.restore();

  if (p > 0.02 && p < 0.995) {
    ctx.globalAlpha = fade * 0.95;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.2 * U;
    ctx.shadowColor = col;
    ctx.shadowBlur = 16 * U;
    ctx.beginPath();
    ctx.moveTo(clipHalf[1][0], clipHalf[1][1]);
    ctx.lineTo(clipHalf[2][0], clipHalf[2][1]);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = fade * (0.35 + 0.65 * p);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.strokeStyle = col;
  ctx.lineWidth = (ev.width ?? 2.6) * U;
  ctx.shadowColor = col;
  ctx.shadowBlur = 10 * U;
  ctx.setLineDash([10 * U, 6 * U]);
  ctx.stroke();
  ctx.restore();

  if (ev.label) tag(ctx, ev.label, cx - 35 * U, cy, col, fade * clamp01((p - 0.5) / 0.35), U);
}

function drawAirdrop(ctx, ev, t, U, project) {
  if (t < ev.in || !ev.at) return;
  if (ev.out && t > ev.out + 0.5) return;
  const c = project(ev.at);
  if (!c) return;
  const edge = project([ev.at[0], Math.min(84, ev.at[1] + (ev.r ?? 0.35))]);
  const R = edge ? Math.max(24 * U, Math.hypot(edge[0] - c[0], edge[1] - c[1])) : 45 * U;
  const fade = clamp01((t - ev.in) / 0.35) * (ev.out ? clamp01((ev.out - t) / 0.45) : 1);
  if (fade <= 0.005) return;
  const col = ev.color || '#38bdf8';
  const dur = ev.dur || 3.8;
  const count = ev.count ?? 7;
  const sz = (ev.size ?? 1) * U;
  const rfn = rng(ev._seed * 31 + 17);

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.fillStyle = rgba(col, 0.1);
  ctx.beginPath(); ctx.arc(c[0], c[1], R, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(c[0], c[1]);
  ctx.rotate((t - ev.in) * 0.25);
  ctx.strokeStyle = rgba(col, 0.75);
  ctx.lineWidth = 2 * U;
  ctx.setLineDash([8 * U, 6 * U]);
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  const dropDur = dur * 0.62;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + rfn() * 0.6;
    const rad = (0.2 + 0.58 * rfn()) * R;
    const lx = c[0] + Math.cos(ang) * rad;
    const ly = c[1] + Math.sin(ang) * rad;
    const t0 = ev.in + (count > 1 ? (i / (count - 1)) * dur * 0.38 : 0);
    const alt = 88 * sz + rfn() * 24 * sz;
    const phase = rfn() * Math.PI * 2;
    if (t < t0) continue;
    const p = clamp01((t - t0) / dropDur);
    if (p < 1) {
      const e = easeOut(p);
      const yOff = (1 - e) * alt;
      const sway = Math.sin((t - t0) * 3.8 + phase) * 9 * sz * (1 - p);
      const px = lx + sway, py = ly - yOff;

      ctx.strokeStyle = rgba(col, 0.45 * fade);
      ctx.lineWidth = 1.4 * U;
      ctx.beginPath(); ctx.arc(lx, ly, (1 - e) * 14 * sz + 4 * sz, 0, Math.PI * 2); ctx.stroke();

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(sway * 0.025);
      const cr = 11 * sz, cyTop = -17 * sz;
      ctx.strokeStyle = rgba('#ffffff', 0.75 * fade);
      ctx.lineWidth = 1.1 * U;
      for (const sx of [-cr, -cr * 0.45, cr * 0.45, cr]) {
        ctx.beginPath(); ctx.moveTo(sx, cyTop); ctx.lineTo(0, -3 * sz); ctx.stroke();
      }
      ctx.fillStyle = col; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6 * U;
      ctx.shadowColor = col; ctx.shadowBlur = 10 * U;
      ctx.beginPath(); ctx.arc(0, cyTop, cr, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, -3 * sz, 2.8 * sz, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else {
      const landAge = t - (t0 + dropDur);
      if (landAge < 0.9) {
        const rp = landAge / 0.9;
        ctx.strokeStyle = rgba(col, (1 - rp) * fade);
        ctx.lineWidth = 2 * U;
        ctx.beginPath(); ctx.arc(lx, ly, lerp(4, 22, rp) * sz, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = col; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4 * U;
      ctx.beginPath(); ctx.arc(lx, ly, 4.2 * sz, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  ctx.restore();
  if (ev.label) tag(ctx, ev.label, c[0] + R * 0.8, c[1] - R * 0.65, col, labelAlpha(ev, t, 3), U);
}

function drawBlockade(ctx, ev, t, U, project) {
  if (t < ev.in) return;
  if (ev.out && t > ev.out + 0.5) return;
  const pts = pathOf(ev, project);
  if (!pts) return;
  const col = ev.color || '#00e5ff';
  const dur = ev.dur || 2.2;
  const u = easeOut(clamp01((t - ev.in) / dur));
  const fade = clamp01((t - ev.in) / 0.25) * (ev.out ? clamp01((ev.out - t) / 0.45) : 1);
  if (fade <= 0.005 || u <= 0.005) return;

  const sm = sampler(pts);
  const len = u * sm.total;
  const N = Math.max(8, Math.round(len / (4 * U)));
  const seg = [];
  for (let i = 0; i <= N; i++) seg.push(sm.pos((i / N) * len));

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  seg.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = rgba(col, 0.16);
  ctx.lineWidth = (ev.width ?? 14) * U;
  ctx.stroke();

  ctx.strokeStyle = col;
  ctx.lineWidth = 3 * U;
  ctx.shadowColor = col;
  ctx.shadowBlur = 12 * U;
  ctx.setLineDash([12 * U, 8 * U]);
  ctx.lineDashOffset = -t * 24 * U;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.shadowBlur = 0;

  // Crossbar perimeter ticks along sealed maritime cordon
  const tickStep = Math.max(26 * U, sm.total / 14);
  ctx.strokeStyle = rgba(col, 0.85);
  ctx.lineWidth = 2.2 * U;
  for (let s = tickStep * 0.5; s <= len; s += tickStep) {
    const [x, y, ang] = sm.at(s);
    const nx = -Math.sin(ang) * 7 * U, ny = Math.cos(ang) * 7 * U;
    ctx.beginPath(); ctx.moveTo(x - nx, y - ny); ctx.lineTo(x + nx, y + ny); ctx.stroke();
  }

  // Pulsing patrol buoys
  const buoyCount = Math.max(2, Math.min(6, Math.round(sm.total / (110 * U))));
  for (let i = 0; i < buoyCount; i++) {
    const bs = ((i + 0.5) / buoyCount) * sm.total;
    if (bs > len) continue;
    const [bx, by] = sm.pos(bs);
    const rp = ((t * 0.85 + i * 0.27) % 1);
    ctx.strokeStyle = rgba(col, (1 - rp) * 0.8);
    ctx.lineWidth = 1.8 * U;
    ctx.beginPath(); ctx.arc(bx, by, lerp(5, 22, rp) * U, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(bx, by, 5 * U, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(bx, by, 2.2 * U, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  if (ev.label) {
    const [mx, my] = sm.pos(sm.total * 0.5);
    tag(ctx, ev.label, mx + 14 * U, my + 22 * U, col, fade * clamp01((u - 0.45) / 0.35), U);
  }
}

// ---------- radar, target lock ----------

function drawRadar(ctx, ev, t, U, project) {
  if (t < ev.in || !ev.at) return;
  const c = project(ev.at);
  if (!c) return;
  const e = project([ev.at[0], Math.min(84, ev.at[1] + (ev.r ?? 3))]);
  if (!e) return;
  const R = Math.hypot(e[0] - c[0], e[1] - c[1]);
  if (R < 4) return;
  const col = ev.color || '#3dff8a';
  const a = clamp01((t - ev.in) / 0.5) * (ev.out ? clamp01((ev.out - t) / 0.4) : 1);
  const ang = (t - ev.in) * (ev.speed ?? 2.4);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(c[0], c[1]);
  ctx.fillStyle = rgba(col, 0.06); ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  if (ctx.createConicGradient) {
    const g = ctx.createConicGradient(ang - Math.PI * 0.55, 0, 0);
    g.addColorStop(0, rgba(col, 0)); g.addColorStop(0.28, rgba(col, 0.42)); g.addColorStop(0.2801, rgba(col, 0)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = rgba(col, 0.25); ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, ang - 0.7, ang); ctx.fill();
  }
  ctx.strokeStyle = rgba(col, 0.85); ctx.lineWidth = 2 * U; ctx.shadowColor = col; ctx.shadowBlur = 10 * U;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
  ctx.shadowBlur = 0; ctx.lineWidth = 1 * U; ctx.strokeStyle = rgba(col, 0.4);
  for (const f of [0.33, 0.66]) { ctx.beginPath(); ctx.arc(0, 0, R * f, 0, Math.PI * 2); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(-R, 0); ctx.lineTo(R, 0); ctx.moveTo(0, -R); ctx.lineTo(0, R); ctx.stroke();
  ctx.strokeStyle = rgba(col, 1); ctx.lineWidth = 2.5 * U;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(ang) * R, Math.sin(ang) * R); ctx.stroke();
  // Physical air-defense radar station & rotating dish at center
  ctx.fillStyle = '#1b2620'; ctx.strokeStyle = col; ctx.lineWidth = 2 * U;
  ctx.beginPath(); ctx.roundRect(-13 * U, -9 * U, 26 * U, 18 * U, 4 * U); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#2d3f35'; ctx.fillRect(-10 * U, -6 * U, 8 * U, 12 * U); // SAM launcher rack
  ctx.save(); ctx.rotate(ang);
  ctx.strokeStyle = '#d9fff0'; ctx.lineWidth = 3 * U; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, 10 * U, -0.9, 0.9); ctx.stroke(); // rotating radar dish
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, 3.2 * U, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.restore();
  for (const b of ev.blips || []) {
    const q = project(b);
    if (!q) continue;
    const ba = Math.atan2(q[1] - c[1], q[0] - c[0]);
    let d = (ang - ba) % (Math.PI * 2);
    if (d < 0) d += Math.PI * 2;
    const glow = Math.exp(-d * 0.9);
    ctx.save();
    ctx.globalAlpha = a * (0.25 + 0.75 * glow);
    ctx.fillStyle = '#ff5a4a'; ctx.shadowColor = '#ff5a4a'; ctx.shadowBlur = 12 * U;
    ctx.beginPath(); ctx.arc(q[0], q[1], 5 * U, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  if (ev.label) tag(ctx, ev.label, c[0] + R * 0.72, c[1] - R * 0.72, col, a, U);
}

function drawTarget(ctx, ev, t, U, project) {
  if (t < ev.in || !ev.at) return;
  const c = project(ev.at);
  if (!c) return;
  const col = ev.color || '#ff3b30';
  const age = t - ev.in;
  const lock = easeOut(clamp01(age / 0.7));
  const a = clamp01(age / 0.2) * (ev.out ? clamp01((ev.out - t) / 0.3) : 1);
  const r = (ev.size ?? 1) * 46 * U * (1 + (1 - lock) * 2.2);
  const flash = lock >= 1 ? 0.6 + 0.4 * Math.sin(age * 10) : 1;
  ctx.save();
  ctx.globalAlpha = a * flash;
  ctx.translate(c[0], c[1]);
  ctx.strokeStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 12 * U; ctx.lineWidth = 2.6 * U;
  ctx.save(); ctx.rotate(age * 1.6 * (1 - lock) + (lock >= 1 ? age * 0.5 : 0));
  ctx.setLineDash([10 * U, 8 * U]); ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  const b = r * 1.25, l = r * 0.45;
  ctx.lineWidth = 3.4 * U;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.beginPath(); ctx.moveTo(sx * b, sy * (b - l)); ctx.lineTo(sx * b, sy * b); ctx.lineTo(sx * (b - l), sy * b); ctx.stroke();
  }
  ctx.lineWidth = 2 * U;
  ctx.beginPath(); ctx.moveTo(-r * 0.35, 0); ctx.lineTo(r * 0.35, 0); ctx.moveTo(0, -r * 0.35); ctx.lineTo(0, r * 0.35); ctx.stroke();
  ctx.restore();
  if (lock >= 1) tag(ctx, ev.label || 'TARGET LOCKED', c[0] + r * 1.4, c[1] - r * 1.1, col, a, U);
}

// ---------- banners ----------

function drawBanner(ctx, ev, t, W, H, U) {
  if (t < ev.in) return;
  const out = ev.out ?? ev.in + (ev.dur || 4);
  if (t > out + 0.5) return;
  const slide = easeOut(clamp01((t - ev.in) / 0.45)) * clamp01((out + 0.45 - t) / 0.45);
  const col = ev.color || '#e11d2e';
  const text = ev.text || 'BREAKING';
  const sub = ev.sub || '';
  ctx.save();
  if (ev.style === 'ticker') {
    const h = 54 * U, y = H - h - 84 * U;
    ctx.globalAlpha = slide;
    ctx.fillStyle = 'rgba(8,10,16,0.88)'; ctx.fillRect(0, y, W, h);
    ctx.fillStyle = col; ctx.fillRect(0, y, 190 * U, h);
    ctx.fillStyle = '#fff'; ctx.font = `900 ${22 * U}px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.fillText(ev.tag || 'LIVE', 95 * U, y + h / 2);
    ctx.save(); ctx.beginPath(); ctx.rect(190 * U, y, W, h); ctx.clip();
    ctx.textAlign = 'left'; ctx.font = `700 ${22 * U}px ${FONT}`;
    const w = ctx.measureText(text).width + 120 * U;
    const x = W - ((t - ev.in) * 140 * U) % (w + W);
    ctx.fillText(text, x, y + h / 2);
    ctx.restore();
  } else {
    const h = 58 * U, y = (ev.y ?? 0.08) * H, x0 = 40 * U;
    ctx.font = `900 ${26 * U}px ${FONT}`;
    const tw = ctx.measureText(text).width + 44 * U;
    ctx.font = `700 ${22 * U}px ${FONT}`;
    const sw = sub ? ctx.measureText(sub).width + 40 * U : 0;
    ctx.translate(-(1 - slide) * (tw + sw + 120 * U), 0);
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 16 * U;
    ctx.fillStyle = col; ctx.fillRect(x0, y, tw, h);
    if (sub) { ctx.fillStyle = 'rgba(8,10,16,0.9)'; ctx.fillRect(x0 + tw, y, sw, h); }
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = `900 ${26 * U}px ${FONT}`; ctx.fillText(text, x0 + 22 * U, y + h / 2 + 1);
    if (sub) { ctx.font = `700 ${22 * U}px ${FONT}`; ctx.fillText(sub, x0 + tw + 20 * U, y + h / 2 + 1); }
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(x0, y + h, tw + sw, 3 * U);
  }
  ctx.restore();
}

// ---------- public API ----------

/** Per-frame camera effects from the events: screen shake, white flash, red siren glow. */
export function warCamera(events, t, W, H) {
  const U = Math.min(W, H) / 1080;
  let dx = 0, dy = 0, flash = 0, siren = 0;
  for (const e of expandWar(events)) {
    if (e.type === 'explosion') {
      const age = t - e.in;
      if (age < 0 || age > 1.2 || e.shake === false) continue;
      const amp = (e.air ? 4 : 15) * (e.size ?? 1) ** 0.6 * U * Math.exp(-age * 5.2);
      dx += Math.sin(t * 83 + e._seed) * amp; dy += Math.cos(t * 71 + e._seed * 2) * amp;
      if (age < 0.2) flash = Math.max(flash, (e.air ? 0.12 : 0.3) * (1 - age / 0.2));
    } else if (e.type === 'banner' && e.siren) {
      const out = e.out ?? e.in + (e.dur || 4);
      if (t >= e.in && t <= out) siren = Math.max(siren, 0.5 + 0.5 * Math.sin((t - e.in) * 7));
    }
  }
  return { dx, dy, flash, siren };
}

function drawRoute(ctx, ev, t, U, project) {
  if (t < ev.in || (ev.out != null && t > ev.out + 0.5)) return;
  const pts = pathOf(ev, project);
  if (!pts) return;
  const col = ev.color || '#38bdf8';
  const dur = ev.dur || 3.0;
  const u = easeOut(clamp01((t - ev.in) / dur));
  const fade = clamp01((t - ev.in) / 0.25) * (ev.out != null ? clamp01((ev.out - t) / 0.45) : 1);
  if (fade <= 0.005 || u <= 0.005) return;

  const sm = sampler(pts);
  const len = u * sm.total;
  const N = Math.max(8, Math.round(len / (4 * U)));
  const seg = [];
  for (let i = 0; i <= N; i++) seg.push(sm.pos((i / N) * len));
  const w = (ev.width ?? 5) * U;

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  seg.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = rgba(col, 0.18);
  ctx.lineWidth = w * 2.8;
  ctx.stroke();

  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.shadowColor = col;
  ctx.shadowBlur = 10 * U;
  if (ev.dash !== false) {
    ctx.setLineDash([12 * U, 8 * U]);
    ctx.lineDashOffset = -t * 38 * U;
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.shadowBlur = 0;

  // Origin beacon and destination beacon when reached
  const p0 = pts[0];
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.arc(p0[0], p0[1], 4.5 * U, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(p0[0], p0[1], 2 * U, 0, Math.PI * 2); ctx.fill();
  if (u >= 0.99) {
    const p1 = pts[pts.length - 1];
    const rp = (t * 1.1) % 1;
    ctx.strokeStyle = rgba(col, 1 - rp);
    ctx.lineWidth = 2 * U;
    ctx.beginPath(); ctx.arc(p1[0], p1[1], lerp(4, 18, rp) * U, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p1[0], p1[1], 3.5 * U, 0, Math.PI * 2); ctx.fill();
  }

  // Optional moving lead asset marker along route
  const icon = ev.icon || 'pulse';
  if (icon !== 'none') {
    const cycle = Math.max(2.5, dur);
    const sIcon = u < 1 ? len : (((t - ev.in) % cycle) / cycle) * sm.total;
    const [ix, iy, ang] = sm.at(sIcon);
    ctx.save();
    ctx.translate(ix, iy);
    ctx.rotate(ang);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 12 * U;
    ctx.lineWidth = 2 * U;
    if (icon === 'plane') {
      const sz = 10 * U;
      ctx.beginPath();
      ctx.moveTo(sz * 1.1, 0); ctx.lineTo(-sz * 0.6, -sz * 0.85); ctx.lineTo(-sz * 0.25, 0); ctx.lineTo(-sz * 0.6, sz * 0.85);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (icon === 'ship' || icon === 'convoy') {
      const sz = 9 * U;
      ctx.beginPath();
      ctx.moveTo(sz * 1.2, 0); ctx.lineTo(sz * 0.3, -sz * 0.55); ctx.lineTo(-sz, -sz * 0.45);
      ctx.lineTo(-sz, sz * 0.45); ctx.lineTo(sz * 0.3, sz * 0.55);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(0, 0, 5.5 * U, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  if (ev.label) {
    const [mx, my] = sm.pos(sm.total * 0.5);
    tag(ctx, ev.label, mx + 12 * U, my - 18 * U, col, fade * clamp01((u - 0.35) / 0.35), U);
  }
}

function drawHeatmap(ctx, ev, t, U, project) {
  if (t < ev.in || (ev.out != null && t > ev.out + 0.5)) return;
  const rawPts = Array.isArray(ev.points) && ev.points.length ? ev.points : (ev.at ? [[ev.at[0], ev.at[1], 1]] : []);
  if (!rawPts.length) return;
  const col = ev.color || '#ff4d2e';
  const dur = ev.dur || 1.6;
  const ramp = easeOut(clamp01((t - ev.in) / dur));
  const fade = ev.out != null ? clamp01((ev.out - t) / 0.5) : 1;
  const master = ramp * fade;
  if (master <= 0.005) return;
  const rDeg = (ev.r ?? 1.2) * (ev.size ?? 1);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  let sumX = 0, sumY = 0, vis = 0;
  for (let i = 0; i < rawPts.length; i++) {
    const [lon, lat, w = 1] = rawPts[i];
    const c = project([lon, lat]);
    if (!c) continue;
    const edge = project([lon, Math.min(84, lat + rDeg)]);
    const baseR = edge ? Math.hypot(edge[0] - c[0], edge[1] - c[1]) : 55 * U;
    const R = Math.max(22 * U, baseR * (0.7 + 0.3 * Math.min(2, w)) * ramp);
    const pulse = 0.88 + 0.12 * Math.sin(t * 2.8 + i * 1.4);
    const a = Math.min(1, 0.72 * Math.max(0.25, Math.min(1.6, w))) * master * pulse;
    const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], R);
    g.addColorStop(0, `rgba(255,250,210,${0.85 * a})`);
    g.addColorStop(0.26, `rgba(255,190,60,${0.66 * a})`);
    g.addColorStop(0.56, rgba(col, 0.38 * a));
    g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(c[0], c[1], R, 0, Math.PI * 2); ctx.fill();
    sumX += c[0]; sumY += c[1]; vis++;
  }
  ctx.restore();
  if (ev.label && vis) tag(ctx, ev.label, sumX / vis + 18 * U, sumY / vis - 18 * U, col, master, U);
}

/** Draw every war event. `project([lon, lat])` returns screen pixels, or null when off the map. */
export function drawWar(ctx, events, t, W, H, project) {
  const list = expandWar(events);
  if (!list.length) return;
  const U = Math.min(W, H) / 1080;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const order = ['heatmap', 'zone', 'capture', 'frontline', 'route', 'blockade', 'radar', 'arrow', 'unit', 'airdrop', 'missile', 'jet', 'explosion', 'target', 'banner'];
  for (const type of order) {
    for (const e of list) {
      if (e.type !== type) continue;
      ctx.save();
      try {
        if (type === 'missile') drawMissile(ctx, e, t, U, project);
        else if (type === 'explosion') drawExplosion(ctx, e, t, U, project);
        else if (type === 'jet') drawJet(ctx, e, t, U, project);
        else if (type === 'arrow') drawArrow(ctx, e, t, U, project);
        else if (type === 'unit') drawUnit(ctx, e, t, U, project);
        else if (type === 'radar') drawRadar(ctx, e, t, U, project);
        else if (type === 'target') drawTarget(ctx, e, t, U, project);
        else if (type === 'zone') drawZone(ctx, e, t, U, project);
        else if (type === 'heatmap') drawHeatmap(ctx, e, t, U, project);
        else if (type === 'capture') drawCapture(ctx, e, t, U, project);
        else if (type === 'route') drawRoute(ctx, e, t, U, project);
        else if (type === 'airdrop') drawAirdrop(ctx, e, t, U, project);
        else if (type === 'blockade') drawBlockade(ctx, e, t, U, project);
        else if (type === 'frontline') drawFrontline(ctx, e, t, U, project);
        else if (type === 'banner') drawBanner(ctx, e, t, W, H, U);
      } finally {
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

/** Full-frame flashes: explosion white-out and the red siren glow. Call last (after the map is drawn). */
export function drawWarScreen(ctx, fx, W, H) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (fx.flash > 0.002) { ctx.fillStyle = `rgba(255,244,225,${fx.flash})`; ctx.fillRect(0, 0, W, H); }
  if (fx.siren > 0.002) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) * 0.62);
    g.addColorStop(0, 'rgba(255,20,20,0)'); g.addColorStop(1, `rgba(255,20,20,${0.55 * fx.siren})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

/** Tactical HUD: corner brackets, scan lines, REC light, timecode, coordinates, centre cross. */
export function drawHud(ctx, W, H, t, o = {}) {
  const U = Math.min(W, H) / 1080;
  const col = o.color || '#7dffb0';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (o.scanlines !== false) {
    ctx.globalAlpha = 0.07; ctx.fillStyle = '#000';
    for (let y = 0; y < H; y += 4 * U + 1) ctx.fillRect(0, y, W, 1.6 * U);
    ctx.globalAlpha = 1;
    const sy = ((t * 120 * U) % (H + 200 * U)) - 100 * U;
    const g = ctx.createLinearGradient(0, sy - 60 * U, 0, sy + 60 * U);
    g.addColorStop(0, 'rgba(125,255,176,0)'); g.addColorStop(0.5, 'rgba(125,255,176,0.045)'); g.addColorStop(1, 'rgba(125,255,176,0)');
    ctx.fillStyle = g; ctx.fillRect(0, sy - 60 * U, W, 120 * U);
  }
  const m = 34 * U, l = 46 * U;
  ctx.strokeStyle = col; ctx.lineWidth = 2.5 * U; ctx.globalAlpha = 0.85; ctx.shadowColor = col; ctx.shadowBlur = 8 * U;
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [W - m, H - m, -1, -1], [m, H - m, 1, -1]]) {
    ctx.beginPath(); ctx.moveTo(x, y + sy * l); ctx.lineTo(x, y); ctx.lineTo(x + sx * l, y); ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = col; ctx.textBaseline = 'top';
  ctx.font = `700 ${17 * U}px ${FONT}`;
  ctx.globalAlpha = 0.95;
  ctx.textAlign = 'left'; ctx.fillText(o.title || 'TACTICAL VIEW', m + 14 * U, m + 12 * U);
  if (o.subtitle) { ctx.globalAlpha = 0.65; ctx.font = `600 ${13 * U}px ${FONT}`; ctx.fillText(o.subtitle, m + 14 * U, m + 36 * U); ctx.globalAlpha = 0.95; }
  ctx.textAlign = 'right';
  const tt = Math.max(0, t), mm = String(Math.floor(tt / 60)).padStart(2, '0'), ss = String(Math.floor(tt % 60)).padStart(2, '0'), ff = String(Math.floor((tt % 1) * 30)).padStart(2, '0');
  ctx.font = `700 ${17 * U}px ${FONT}`;
  ctx.fillText(`${mm}:${ss}:${ff}`, W - m - 14 * U, m + 12 * U);
  if (Math.floor(t * 1.6) % 2 === 0) { ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(W - m - 118 * U, m + 21 * U, 5.5 * U, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = col; ctx.font = `600 ${13 * U}px ${FONT}`;
  if (o.coords) { ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(o.coords, m + 14 * U, H - m - 12 * U); }
  ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.globalAlpha = 0.65;
  ctx.fillText(o.right || 'MAPCAST // WAR ROOM', W - m - 14 * U, H - m - 12 * U);
  ctx.globalAlpha = 0.5; ctx.lineWidth = 1.6 * U;
  const c = 16 * U;
  ctx.beginPath(); ctx.moveTo(W / 2 - c, H / 2); ctx.lineTo(W / 2 - c / 3, H / 2); ctx.moveTo(W / 2 + c / 3, H / 2); ctx.lineTo(W / 2 + c, H / 2);
  ctx.moveTo(W / 2, H / 2 - c); ctx.lineTo(W / 2, H / 2 - c / 3); ctx.moveTo(W / 2, H / 2 + c / 3); ctx.lineTo(W / 2, H / 2 + c); ctx.stroke();
  ctx.restore();
}

/** Night-vision / dusk / cold colour grade over the finished frame. */
export function drawWarGrade(ctx, W, H, mode, strength = 0.6) {
  if (!mode || mode === 'none') return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (mode === 'nv') {
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = `rgba(110,255,140,${strength})`; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = `rgba(0,70,20,${strength * 0.45})`; ctx.fillRect(0, 0, W, H);
  } else if (mode === 'dusk') {
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = `rgba(255,150,100,${strength * 0.8})`; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = `rgba(255,70,30,${strength * 0.6})`; ctx.fillRect(0, 0, W, H);
  } else if (mode === 'cold') {
    ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = `rgba(61,184,255,${strength})`; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

/** One-line field reference per event type (used by the schema descriptions and the studio). */
export const WAR_DOC = {
  missile: 'from/to [lon,lat]; dur; arc; trail; color; size; intercept:{from,at}; impact:false',
  explosion: 'at [lon,lat]; size; air; nuke; color; scorch',
  jet: 'path [[lon,lat],...]; variant fighter|bomber|drone|heli; count; size; contrail; strike:{to,at}',
  arrow: 'path; color; width; label; out',
  unit: 'path; variant ship|tank|sub|artillery; color; size',
  radar: 'at; r (degrees); blips; speed',
  target: 'at; label; out',
  zone: 'at+r (degrees) or poly; color; label',
  capture: 'at+r or poly; dir (sweep deg); dur; hatch; color; label; out',
  route: 'path [[lon,lat],...]; icon none|ship|plane|convoy|pulse; dash; dur; width; color; label; out',
  heatmap: 'points [[lon,lat,weight?],...] or at; r (degrees); color; dur; label; out',
  airdrop: 'at [lon,lat]; r (degrees); count; dur; color; label; out',
  blockade: 'path [[lon,lat],...]; dur; width; color; label; out',
  frontline: 'path; color; side left|right',
  banner: 'text; sub; style breaking|ticker; siren; color',
};
