import { spawn, execFileSync } from 'node:child_process';
import os from 'node:os';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { normalizeScene } from './scene.js';
import { contextCountries, findCity, loadRegions, prepareCountry, project, resolveHighlights } from './geo.js';
import { cachedFetch } from './cache.js';
import { attribution, fetchTile, getBasemap } from './tiles.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://mapcast.local';
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.svg': 'image/svg+xml',
};
// Flag artwork from flag-icons (MIT); the flag designs themselves are public domain.
const FLAGS = 'https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/4x3';

// flag-icons SVGs only carry a viewBox; give them a large intrinsic size so they rasterize crisply.
function sizedSvg(buf) {
  return Buffer.from(buf.toString('utf8').replace('<svg ', '<svg width="2560" height="1920" preserveAspectRatio="none" '));
}

export async function prepare(sceneInput, baseDir = process.cwd()) {
  const scene = normalizeScene(sceneInput);
  const resolveAsset = (src, kind) => {
    const candidates = [resolve(baseDir, src), resolve(ROOT, src), resolve(process.cwd(), src)];
    const found = candidates.find((p) => existsSync(p));
    if (!found) throw new Error(`${kind} file not found: "${src}" (checked ${baseDir})`);
    return found;
  };
  const mediaMap = new Map();
  const registerMedia = (src) => {
    const found = resolveAsset(src, 'Image');
    for (const [id, info] of mediaMap) if (info.path === found) return id;
    const ext = extname(found).toLowerCase() || '.png';
    const id = `m${mediaMap.size}${ext}`;
    mediaMap.set(id, { path: found, type: TYPES[ext] || 'image/png' });
    return id;
  };
  if (scene.audio) scene.audio = resolveAsset(scene.audio, 'Audio');
  if (Array.isArray(scene.images) && scene.images.length) {
    scene.images = scene.images.map((im) => ({ ...im, _mediaId: registerMedia(im.src) }));
  }
  if (Array.isArray(scene.callouts) && scene.callouts.length) {
    scene.callouts = scene.callouts.map((c) => {
      if (!c.image) return c;
      const spec = typeof c.image === 'string' ? { src: c.image } : c.image;
      return { ...c, _mediaId: registerMedia(spec.src), _imgSize: spec.size, _imgRadius: spec.radius };
    });
  }
  const { all, matched } = await resolveHighlights(scene.highlights, scene.pov);
  const countries = matched.map(prepareCountry);

  for (const [i, h] of scene.highlights.entries()) {
    const c = countries[i];
    h.label ??= c.name.toUpperCase();
    if (h.style === 'flag' && !c.iso2) {
      console.warn(`warning: no flag for ${c.name}; using a solid fill`);
      h.style = 'solid';
    }
    if (h.capital) {
      const city = await findCity(c.code, h.capital, c.region);
      if (!city) console.warn(`warning: could not find ${h.capital === true ? 'a capital' : `"${h.capital}"`} in ${c.name}`);
      else {
        const [lon, lat] = city.lonlat;
        c.city = { name: city.name, point: project([lon + 360 * Math.round((c.centerLon - lon) / 360), lat]) };
      }
    }
  }

  // Neighbouring land is needed for the sea grid, paper maps and neighbour borders.
  let context = null;
  if (scene.effects.grid || scene.effects.borders || scene.basemap === 'paper') {
    const box = countries.reduce((b, c) => [Math.min(b[0], c.frameBox[0]), Math.min(b[1], c.frameBox[1]), Math.max(b[2], c.frameBox[2]), Math.max(b[3], c.frameBox[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const span = Math.max(box[2] - box[0], box[3] - box[1]);
    const aspect = Math.max(scene.width / scene.height, scene.height / scene.width);
    const reach = span * (aspect / scene.camera.fill) * (scene.camera.move === 'zoom-in' ? 1 / scene.camera.from : 1.3);
    const view = [box[0] - reach, box[1] - reach, box[2] + reach, box[3] + reach];
    context = contextCountries(all, view, countries[0].centerLon, span / 1500);
    // A state or province also gets its sibling subdivisions' borders (thin lines only, not the land mask).
    const parents = new Set(countries.filter((c) => c.region).map((c) => c.code));
    if (parents.size) {
      const siblings = (await loadRegions()).filter((f) => parents.has(f.properties.adm0_a3));
      context.push(...contextCountries(siblings, view, countries[0].centerLon, span / 1500).map((r) => ({ ...r, linesOnly: true })));
    }
  }

  const basemap = scene.basemap === 'paper'
    ? { name: 'paper', kind: 'paper' }
    : { name: scene.basemap, kind: 'tiles', maxZoom: getBasemap(scene.basemap).maxZoom, sharpness: 1.0 };
  return { ...scene, basemap, countries, context, _mediaMap: mediaMap };
}

function findExistingChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH && existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  try {
    const p = chromium.executablePath();
    if (p && existsSync(p)) return p;
  } catch {}
  const cacheDir = join(os.homedir(), '.cache', 'ms-playwright');
  if (existsSync(cacheDir)) {
    const dirs = readdirSync(cacheDir).sort().reverse();
    for (const d of dirs) {
      for (const rel of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux64/chrome']) {
        const cand = join(cacheDir, d, rel);
        if (existsSync(cand)) return cand;
      }
    }
  }
  return null;
}

// Launch headless Chromium, reusing an existing Playwright browser or downloading it on first use.
async function launchBrowser() {
  const args = ['--disable-web-security'];
  if (process.getuid?.() === 0) args.push('--no-sandbox');
  const existing = findExistingChromium();
  const opts = existing ? { executablePath: existing, args } : { args };
  try {
    return await chromium.launch(opts);
  } catch (e) {
    if (!/Executable doesn't exist|browserType.launch: .*install/i.test(e.message)) throw e;
    console.error('mapcast: downloading Chromium for rendering (one time, about 100 MB)...');
    const cli = join(dirname(fileURLToPath(import.meta.resolve('playwright/package.json'))), 'cli.js');
    await new Promise((res, rej) => {
      // stdout is reserved for the MCP protocol, so the installer's output goes to stderr.
      const p = spawn(process.execPath, [cli, 'install', 'chromium-headless-shell'], { stdio: ['ignore', 2, 2] });
      p.on('error', rej);
      p.on('close', (code) => (code === 0 ? res() : rej(new Error('Chromium download failed. Run "npx playwright install chromium-headless-shell" and try again.'))));
    });
    return chromium.launch({ args });
  }
}

export async function openPage(payload) {
  const { _mediaMap, ...pagePayload } = payload;
  const mediaCache = new Map();
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: pagePayload.width, height: pagePayload.height }, deviceScaleFactor: 1 });
  await page.route(`${ORIGIN}/**`, async (route) => {
    let path = new URL(route.request().url()).pathname;
    if (path === '/') path = '/index.html';
    try {
      const tile = path.match(/^\/tile\/([\w-]+)\/(\d+)\/(-?\d+)\/(\d+)\.jpg$/);
      let body;
      let contentType;
      const flag = path.match(/^\/flag\/([a-z]{2})\.svg$/);
      if (tile) body = await fetchTile(tile[1], +tile[2], +tile[3], +tile[4]);
      else if (flag) body = sizedSvg(await cachedFetch(`${FLAGS}/${flag[1]}.svg`, `flags/${flag[1]}.svg`));
      else if (path.startsWith('/media/') && _mediaMap) {
        const id = path.slice(7);
        const entry = _mediaMap.get(id);
        if (entry) {
          body = mediaCache.get(id) ?? await readFile(entry.path);
          mediaCache.set(id, body);
          contentType = entry.type;
        }
      }
      else if (path.startsWith('/font/')) body = await readFile(join(ROOT, 'assets/fonts', path.slice(6)));
      else body = await readFile(join(ROOT, 'src/page', path));
      if (!body) return route.fulfill({ status: 404 });
      await route.fulfill({ body, contentType: contentType || TYPES[extname(path)] || 'application/octet-stream' });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => window.mapcastReady);
  const info = await page.evaluate((p) => window.mapcast.init(p), pagePayload);
  if (info.missing) console.warn(`warning: ${info.missing} map tiles could not be downloaded; those areas will look blurry`);
  payload.attribution = pagePayload.basemap.kind === 'paper'
    ? 'Borders: Natural Earth (public domain)'
    : attribution(pagePayload.basemap.name, info.levels.map((l) => l.z));
  return { browser, page };
}

async function frame(page, t) {
  await page.evaluate((time) => window.mapcast.draw(time), t);
  // JPEG capture is ~8x faster than PNG; at quality 95 it is visually lossless before the H.264 encode.
  return page.screenshot({ type: 'jpeg', quality: 95 });
}

function ffmpeg(args) {
  const proc = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  proc.stdin.on('error', () => {});
  let err = '';
  proc.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  const done = new Promise((resolve, reject) => {
    proc.on('error', () => reject(new Error('ffmpeg is needed for .mp4 and .gif output and was not found. Install it (macOS: brew install ffmpeg, Ubuntu/Debian: sudo apt install ffmpeg, Windows: winget install ffmpeg) or set FFMPEG_PATH. Stills (.png, .jpg) work without it.')));
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed:\n${err}`))));
  });
  return { proc, done };
}

const STILLS = ['.png', '.jpg', '.jpeg'];
export const FORMATS = [...STILLS, '.mp4', '.gif'];

// Render a scene to .mp4, .gif or a still (.png/.jpg, default the final frame).
// `previewWidth` also returns a small JPEG of the final frame (base64) so agents can look at the result.
export async function render(sceneInput, out, { at, onProgress, previewWidth, baseDir } = {}) {
  const ext = extname(out).toLowerCase();
  if (!FORMATS.includes(ext)) throw new Error(`Output must end in ${FORMATS.join(', ')} (got "${out}")`);
  const payload = await prepare(sceneInput, baseDir);
  await mkdir(dirname(resolve(out)), { recursive: true });
  const finalAt = at ?? payload.duration;
  if (STILLS.includes(ext)) {
    const stillPayload = { ...payload, _mosaicWindow: [finalAt, finalAt] };
    const { browser, page } = await openPage(stillPayload);
    try {
      await page.evaluate((time) => window.mapcast.draw(time), finalAt);
      await page.screenshot({ path: out, type: ext === '.png' ? 'png' : 'jpeg', quality: ext === '.png' ? undefined : 92 });
      const preview = previewWidth ? await page.evaluate((w) => window.mapcast.preview(w), previewWidth) : undefined;
      return { out, attribution: stillPayload.attribution, duration: payload.duration, width: payload.width, height: payload.height, preview };
    } finally {
      await browser.close();
    }
  }
  let hasNvenc = false;
  if (ext === '.mp4') {
    try {
      execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=256x256:d=0.05', '-frames:v', '1', '-c:v', 'h264_nvenc', '-f', 'null', '-'], { stdio: 'ignore' });
      hasNvenc = true;
    } catch {}
  }
  const lowMem = os.totalmem() < 4e9;
  const codec = ext === '.gif'
    ? ['-vf', 'fps=15,scale=iw/2:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse']
    : hasNvenc
      ? ['-c:v', 'h264_nvenc', '-pix_fmt', 'yuv420p', '-cq', '18', '-preset', 'p6', '-movflags', '+faststart']
      : ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', lowMem ? 'fast' : 'medium', ...(lowMem ? ['-threads', '1'] : []), '-movflags', '+faststart'];
  // An optional soundtrack is padded/clamped via apad + -shortest so short voiceovers never truncate the video.
  const audio = ext === '.mp4' && payload.audio ? ['-i', payload.audio, '-af', 'apad', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-map', '0:v', '-map', '1:a'] : [];
  const { proc, done } = ffmpeg(['-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(payload.fps), '-i', '-', ...audio, ...codec, out]);
  const total = Math.round(payload.duration * payload.fps);
  const chunkSize = lowMem ? 450 : 1200;
  const maxWorkers = Number(process.env.MAPCAST_WORKERS) || (lowMem ? 2 : os.totalmem() >= 12e9 ? 4 : 3);
  const workers = total >= 16 ? Math.min(maxWorkers, Math.max(1, os.cpus().length)) : 1;
  let written = 0, preview;
  const usedAttrs = new Set();
  try {
    for (let startF = 0; startF < total; startF += chunkSize) {
      const endF = Math.min(total, startF + chunkSize);
      const isLastChunk = endF === total;
      const chunkPayload = total > chunkSize
        ? { ...payload, _mosaicWindow: [startF / payload.fps, Math.max(startF, endF - 1) / payload.fps] }
        : payload;
      const chunkWorkers = Math.min(workers, endF - startF);
      const sessions = [];
      try {
        await Promise.all(Array.from({ length: chunkWorkers }, async () => { sessions.push(await openPage(chunkPayload)); }));
        if (chunkPayload.attribution) {
          for (const part of chunkPayload.attribution.split('; ')) if (part) usedAttrs.add(part);
        }
        const pages = sessions.map((x) => x.page);
        const count = endF - startF;
        const bufs = new Array(count);
        let next = 0, localWritten = 0, flushing = false;
        const flush = async () => {
          if (flushing) return;
          flushing = true;
          while (localWritten < count && bufs[localWritten]) {
            const buf = bufs[localWritten];
            bufs[localWritten] = null;
            if (!proc.stdin.write(buf)) await new Promise((r) => proc.stdin.once('drain', r));
            localWritten++;
            written++;
            onProgress?.(written, total);
          }
          flushing = false;
        };
        await Promise.all(pages.map(async (p) => {
          while (true) {
            const k = next++;
            if (k >= count) break;
            bufs[k] = await frame(p, (startF + k) / payload.fps);
            await flush();
          }
        }));
        await flush();
        if (isLastChunk && previewWidth) {
          await pages[0].evaluate((time) => window.mapcast.draw(time), finalAt);
          preview = await pages[0].evaluate((w) => window.mapcast.preview(w), previewWidth);
        }
      } finally {
        await Promise.all(sessions.map((x) => x.browser.close()));
      }
    }
    proc.stdin.end();
    await done;
  } catch (e) {
    proc.kill();
    throw e;
  }
  const attributionLine = [...usedAttrs].join('; ') || payload.attribution;
  return { out, attribution: attributionLine, duration: payload.duration, width: payload.width, height: payload.height, preview };
}
