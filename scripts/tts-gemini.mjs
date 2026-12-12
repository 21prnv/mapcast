#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function loadApiConfig() {
  const envVars = {};
  const envPath = join(ROOT, '.env');
  if (existsSync(envPath)) {
    for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = rawLine.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
      if (m) envVars[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2').trim();
    }
  }
  const openrouterKey = process.env.OPENROUTER_API_KEY || envVars.OPENROUTER_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY || envVars.GEMINI_API_KEY;
  const key = openrouterKey || geminiKey;
  if (!key || /your_gemini_api_key/i.test(key)) {
    throw new Error('Valid API key not found in environment or .env');
  }
  const provider = openrouterKey || key.startsWith('sk-or-') ? 'openrouter' : 'google';
  return { key, provider };
}

function parseArgs(argv) {
  const opts = {
    mode: 'single',
    batchSize: 0,
    voice: 'Charon',
    style: 'Speak in a focused, authoritative, crisp geopolitical documentary narrator voice with steady medium-fast pacing and clean pauses.',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') opts.out = argv[++i];
    else if (a === '--mode') opts.mode = argv[++i];
    else if (a === '--batch-size') opts.batchSize = Math.max(0, parseInt(argv[++i], 10) || 0);
    else if (a === '--voice') opts.voice = argv[++i];
    else if (a === '--model') opts.model = argv[++i];
    else if (a === '--style') opts.style = argv[++i];
    else if (a === '--script') opts.script = argv[++i];
    else if (a === '--test') opts.testText = argv[++i];
    else if (!a.startsWith('--')) opts.scene = a;
  }
  if (!['single', 'chunks'].includes(opts.mode)) {
    throw new Error(`--mode must be "single" (1 request) or "chunks" (per-cue requests), got "${opts.mode}"`);
  }
  if ((!opts.scene && !opts.testText) || !opts.out) {
    console.error('Usage: node scripts/tts-gemini.mjs <scene.json> -o <out.m4a|out.wav> [--mode single|chunks] [--voice Charon] [--model ...] [--script overrides.json]');
    console.error('   or: node scripts/tts-gemini.mjs --test "Hello" -o /tmp/test.wav [--voice Charon] [--model ...]');
    process.exit(1);
  }
  return opts;
}

export function toSpokenText(text) {
  return String(text)
    .replace(/\b(\d+)\.(\d+)\b/g, '$1 point $2')
    .replace(/(\d+)\s*%/g, '$1 percent')
    .replace(/\bINS\s+Baaz\b/gi, 'I N S Bahz')
    .replace(/\bINS\b/g, 'I N S')
    .replace(/\bP-8I\b/gi, 'P-8-I')
    .replace(/\bSu-30MKIs\b/gi, 'Sukhoi thirty M K Is')
    .replace(/\bSu-30s\b/gi, 'S U thirties')
    .replace(/\bPLAAF\b/g, 'P L A A F')
    .replace(/\bLAC\b/g, 'L A C');
}

function wavDurationSec(wavPath) {
  const out = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1', wavPath,
  ], { encoding: 'utf8' }).trim();
  return parseFloat(out) || 0;
}

function decodeAudioToWav(raw, mime, outWav) {
  const isRiff = raw.length >= 4 && raw.subarray(0, 4).toString('ascii') === 'RIFF';
  const rateMatch = (mime || '').match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const args = isRiff || /mpeg|mp3|wav|ogg|opus|flac/i.test(mime || '')
    ? ['-y', '-v', 'error', '-i', 'pipe:0', '-ar', '48000', '-ac', '2', outWav]
    : ['-y', '-v', 'error', '-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', 'pipe:0', '-ar', '48000', '-ac', '2', outWav];
  execFileSync('ffmpeg', args, { input: raw });
  return wavDurationSec(outWav);
}

async function synthesizeViaOpenRouter(key, model, voice, style, text, outWav) {
  const url = 'https://openrouter.ai/api/v1/audio/speech';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
      'HTTP-Referer': 'https://github.com/Fire162/mapcast',
      'X-Title': 'mapcast-narration',
    },
    body: JSON.stringify({
      model,
      input: text,
      voice,
      instructions: style,
      response_format: 'wav',
    }),
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    const err = new Error(`OpenRouter TTS (${model}) failed (HTTP ${res.status}): ${errBody.slice(0, 350)}`);
    err.status = res.status;
    throw err;
  }
  const contentType = res.headers.get('content-type') || 'audio/wav';
  const buf = Buffer.from(await res.arrayBuffer());
  return decodeAudioToWav(buf, contentType, outWav);
}

async function synthesizeViaGoogle(key, model, voice, style, text, outWav) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `${style}\n"${text}"` }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice },
          },
        },
      },
    }),
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    const err = new Error(`Google AI Studio TTS (${model}) failed (HTTP ${res.status}): ${errBody.slice(0, 350)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part) throw new Error('Gemini TTS response missing inlineData audio');
  const raw = Buffer.from(part.inlineData.data, 'base64');
  return decodeAudioToWav(raw, part.inlineData.mimeType || 'audio/L16;rate=24000', outWav);
}

export async function synthesizeSegment(cfg, model, voice, style, text, outWav) {
  const fallbacks = cfg.provider === 'openrouter'
    ? ['google/gemini-3.8-flash-lite-tts', 'google/gemini-2.5-flash-tts']
    : ['gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts'];
  const candidates = [model, ...fallbacks].filter((m, i, all) => m && all.indexOf(m) === i);
  const run = (m) => (cfg.provider === 'openrouter'
    ? synthesizeViaOpenRouter(cfg.key, m, voice, style, text, outWav)
    : synthesizeViaGoogle(cfg.key, m, voice, style, text, outWav));

  for (let i = 0; i < candidates.length; i++) {
    try {
      return await run(candidates[i]);
    } catch (err) {
      if (err?.status === 429 && i + 1 < candidates.length) {
        console.warn(`warning: ${candidates[i]} returned HTTP 429; falling back to ${candidates[i + 1]}`);
        continue;
      }
      throw err;
    }
  }
}

export function detectSilences(wavPath, noiseDb = -34, minDur = 0.45) {
  const res = spawnSync('ffmpeg', [
    '-hide_banner', '-i', wavPath, '-af', `silencedetect=noise=${noiseDb}dB:d=${minDur}`, '-f', 'null', '-',
  ], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`ffmpeg silencedetect failed: ${res.stderr || ''}`);
  const stderr = res.stderr || '';
  const total = wavDurationSec(wavPath);
  const gaps = [];
  let start = null;
  for (const line of stderr.split(/\r?\n/)) {
    const ms = line.match(/silence_start:\s*([0-9.]+)/);
    if (ms) start = parseFloat(ms[1]);
    const me = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
    if (me && start !== null) {
      const end = parseFloat(me[1]);
      const dur = parseFloat(me[2]);
      const mid = (start + end) / 2;
      if (start > 0.15 && end < total - 0.15) gaps.push({ start, end, mid, dur });
      start = null;
    }
  }
  return { total, gaps };
}

// Match N-1 split boundaries to detected silence gaps via monotonic DP guided by spoken character weights.
export function chooseSplitBoundaries(spokenLines, totalDur, gaps) {
  const n = spokenLines.length;
  if (n <= 1) return [[0, totalDur]];
  const weights = spokenLines.map((s) => Math.max(1, s.trim().length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let cum = 0;
  const targets = [];
  for (let i = 0; i < n - 1; i++) {
    cum += weights[i];
    targets.push((cum / totalWeight) * totalDur);
  }

  let chosenCuts;
  if (gaps.length >= n - 1) {
    const m = gaps.length;
    const K = n - 1;
    const dp = Array.from({ length: K + 1 }, () => Array(m + 1).fill(Infinity));
    const back = Array.from({ length: K + 1 }, () => Array(m + 1).fill(-1));
    dp[0].fill(0);
    for (let k = 1; k <= K; k++) {
      for (let j = k; j <= m; j++) {
        const gap = gaps[j - 1];
        // Prefer gaps near cumulative text length and reward longer silent pauses cleanly.
        const err = Math.abs(gap.mid - targets[k - 1]) / Math.max(1, totalDur) * 10 - Math.min(gap.dur, 2.5) * 0.8;
        for (let p = k - 1; p < j; p++) {
          const score = dp[k - 1][p] + err;
          if (score < dp[k][j]) {
            dp[k][j] = score;
            back[k][j] = p;
          }
        }
      }
    }
    let bestJ = K;
    for (let j = K; j <= m; j++) if (dp[K][j] < dp[K][bestJ]) bestJ = j;
    chosenCuts = Array(K);
    for (let k = K, cur = bestJ; k >= 1; k--) {
      chosenCuts[k - 1] = gaps[cur - 1].mid;
      cur = back[k][cur];
    }
  } else {
    // Fallback if fewer silent pauses were found: snap available pauses to nearest targets, fill any gap proportionally.
    chosenCuts = [...targets];
    const used = new Set();
    for (const g of [...gaps].sort((a, b) => b.dur - a.dur)) {
      let bestK = -1, bestDist = Infinity;
      for (let k = 0; k < chosenCuts.length; k++) {
        if (used.has(k)) continue;
        const dist = Math.abs(g.mid - targets[k]);
        if (dist < bestDist) { bestDist = dist; bestK = k; }
      }
      if (bestK >= 0) { chosenCuts[bestK] = g.mid; used.add(bestK); }
    }
    chosenCuts.sort((a, b) => a - b);
  }

  const spans = [];
  let prev = 0;
  for (const cut of chosenCuts) {
    spans.push([prev, cut]);
    prev = cut;
  }
  spans.push([prev, totalDur]);
  return spans;
}

function trimEdgeSilence(inWav, outWav) {
  execFileSync('ffmpeg', [
    '-y', '-v', 'error', '-i', inWav,
    '-af', 'silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB,areverse',
    outWav,
  ]);
  return wavDurationSec(outWav);
}

function fitToSlot(rawWav, outWav, slot) {
  const dur = wavDurationSec(rawWav);
  if (dur > slot) {
    const tempo = Math.min(1.22, +(dur / slot).toFixed(3));
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', rawWav, '-af', `atempo=${tempo}`, outWav]);
    return { rawDur: dur, finalDur: wavDurationSec(outWav), tempo };
  }
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', rawWav, '-c:a', 'copy', outWav]);
  return { rawDur: dur, finalDur: dur, tempo: 1 };
}

async function generateBatchSegments(cfg, model, opts, spokenLines, tmpDir, batchPrefix = 'b0') {
  const fullWav = join(tmpDir, `${batchPrefix}_full.wav`);
  const singleStyle = `${opts.style} Read every line in order with a clean 1.2-second silent pause between lines; do not speak any brackets or markers.`;
  const combinedText = spokenLines.map((line) => `${line}\n...`).join('\n\n');
  await synthesizeSegment(cfg, model, opts.voice, singleStyle, combinedText, fullWav);

  let { total, gaps } = detectSilences(fullWav, -34, 0.55);
  if (gaps.length < spokenLines.length - 1) {
    ({ total, gaps } = detectSilences(fullWav, -30, 0.30));
  }
  const spans = chooseSplitBoundaries(spokenLines, total, gaps);
  console.log(`batch ${batchPrefix} split: total=${total.toFixed(2)}s pauses_found=${gaps.length} cues=${spokenLines.length} (1 API call)`);

  return spans.map(([t0, t1], i) => {
    const sliceWav = join(tmpDir, `${batchPrefix}_slice_${i}.wav`);
    const trimWav = join(tmpDir, `${batchPrefix}_seg_${i}_raw.wav`);
    execFileSync('ffmpeg', [
      '-y', '-v', 'error', '-i', fullWav,
      '-ss', String(Math.max(0, t0)), '-to', String(Math.max(t0 + 0.1, t1)),
      '-c:a', 'copy', sliceWav,
    ]);
    trimEdgeSilence(sliceWav, trimWav);
    return trimWav;
  });
}

async function generateSegmentsSingleRequest(cfg, model, opts, spokenLines, tmpDir) {
  const step = opts.batchSize > 0 ? opts.batchSize : spokenLines.length;
  const outWavs = [];
  for (let start = 0, b = 0; start < spokenLines.length; start += step, b++) {
    const slice = spokenLines.slice(start, start + step);
    const batchWavs = await generateBatchSegments(cfg, model, opts, slice, tmpDir, `b${b}`);
    outWavs.push(...batchWavs);
  }
  return outWavs;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cfg = loadApiConfig();
  const model = opts.model || (cfg.provider === 'openrouter' ? 'google/gemini-3.8-flash-tts' : 'gemini-3.8-flash-tts');

  if (opts.testText) {
    const outPath = resolve(opts.out);
    mkdirSync(dirname(outPath), { recursive: true });
    const dur = await synthesizeSegment(cfg, model, opts.voice, opts.style, toSpokenText(opts.testText), outPath);
    console.log(`provider=${cfg.provider} model=${model} voice=${opts.voice} test_dur=${dur.toFixed(2)}s out=${outPath}`);
    return;
  }

  const scenePath = resolve(opts.scene);
  const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
  const totalDur = Number(scene.duration) || 30;
  const overrides = opts.script ? JSON.parse(readFileSync(resolve(opts.script), 'utf8')) : null;
  const cues = Array.isArray(overrides)
    ? overrides
    : (scene.captions || []).map(([t0, t1, text]) => ({ start: t0, end: t1, text }));
  if (!cues.length) throw new Error('No caption cues or script entries found to narrate');

  const tmpDir = join('/tmp', `mapcast-tts-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
  try {
    const normalizedCues = cues.map((cue, i) => {
      const start = Number(Array.isArray(cue) ? cue[0] : cue.start);
      const nextStart = i + 1 < cues.length ? Number(Array.isArray(cues[i + 1]) ? cues[i + 1][0] : cues[i + 1].start) : totalDur;
      const end = Math.min(nextStart - 0.15, Number(Array.isArray(cue) ? cue[1] : cue.end));
      const spoken = toSpokenText(Array.isArray(cue) ? cue[2] : cue.text);
      return { start, end, spoken };
    });

    const rawWavs = opts.mode === 'single'
      ? await generateSegmentsSingleRequest(cfg, model, opts, normalizedCues.map((c) => c.spoken), tmpDir)
      : await (async () => {
        const list = [];
        for (let i = 0; i < normalizedCues.length; i++) {
          const w = join(tmpDir, `seg_${i}_raw.wav`);
          await synthesizeSegment(cfg, model, opts.voice, opts.style, normalizedCues[i].spoken, w);
          list.push(w);
        }
        return list;
      })();

    const timedClips = [];
    for (let i = 0; i < normalizedCues.length; i++) {
      const { start, end } = normalizedCues[i];
      const fitWav = join(tmpDir, `seg_${i}.wav`);
      const slot = Math.max(0.8, end - start);
      const { rawDur, finalDur, tempo } = fitToSlot(rawWavs[i], fitWav, slot);
      const speedNote = tempo > 1 ? ` -> atempo=${tempo}x (${finalDur.toFixed(2)}s)` : ` (fits in ${slot.toFixed(2)}s)`;
      console.log(`seg ${i + 1}/${normalizedCues.length} [${start}..${end}s]: ${rawDur.toFixed(2)}s${speedNote}`);
      timedClips.push({ start, path: fitWav });
    }

    const outPath = resolve(opts.out);
    mkdirSync(dirname(outPath), { recursive: true });
    const inputs = [];
    const filterParts = [];
    const mixLabels = [];
    timedClips.forEach((clip, idx) => {
      inputs.push('-i', clip.path);
      const ms = Math.max(0, Math.round(clip.start * 1000));
      filterParts.push(`[${idx}:a]adelay=${ms}|${ms}[d${idx}]`);
      mixLabels.push(`[d${idx}]`);
    });
    const filter = `${filterParts.join(';')};${mixLabels.join('')}amix=inputs=${timedClips.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,apad[outa]`;
    execFileSync('ffmpeg', [
      '-y', '-v', 'error', ...inputs,
      '-filter_complex', filter, '-map', '[outa]',
      '-t', String(totalDur),
      ...(outPath.endsWith('.wav') ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']),
      outPath,
    ]);
    console.log(`wrote synced voice track: ${outPath} (${totalDur}s, mode=${opts.mode}, provider=${cfg.provider}, voice=${opts.voice}, model=${model})`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
