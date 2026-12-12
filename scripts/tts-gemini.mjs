#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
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
    voice: 'Charon',
    style: 'Speak in a focused, authoritative, crisp geopolitical documentary narrator voice with steady medium-fast pacing and clean pauses.',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') opts.out = argv[++i];
    else if (a === '--voice') opts.voice = argv[++i];
    else if (a === '--model') opts.model = argv[++i];
    else if (a === '--style') opts.style = argv[++i];
    else if (a === '--script') opts.script = argv[++i];
    else if (a === '--test') opts.testText = argv[++i];
    else if (!a.startsWith('--')) opts.scene = a;
  }
  if ((!opts.scene && !opts.testText) || !opts.out) {
    console.error('Usage: node scripts/tts-gemini.mjs <scene.json> -o <out.m4a|out.wav> [--voice Charon] [--model ...] [--script overrides.json]');
    console.error('   or: node scripts/tts-gemini.mjs --test "Hello" -o /tmp/test.wav [--voice Charon] [--model ...]');
    process.exit(1);
  }
  return opts;
}

function toSpokenText(text) {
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
    throw new Error(`OpenRouter TTS (${model}) failed (HTTP ${res.status}): ${errBody.slice(0, 350)}`);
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
    throw new Error(`Google AI Studio TTS (${model}) failed (HTTP ${res.status}): ${errBody.slice(0, 350)}`);
  }
  const data = await res.json();
  const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part) throw new Error('Gemini TTS response missing inlineData audio');
  const raw = Buffer.from(part.inlineData.data, 'base64');
  return decodeAudioToWav(raw, part.inlineData.mimeType || 'audio/L16;rate=24000', outWav);
}

async function synthesizeSegment(cfg, model, voice, style, text, outWav) {
  return cfg.provider === 'openrouter'
    ? synthesizeViaOpenRouter(cfg.key, model, voice, style, text, outWav)
    : synthesizeViaGoogle(cfg.key, model, voice, style, text, outWav);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cfg = loadApiConfig();
  const model = opts.model || (cfg.provider === 'openrouter' ? 'google/gemini-3.8-flash-tts' : 'gemini-2.5-flash-preview-tts');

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
    const timedClips = [];
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i];
      const start = Number(Array.isArray(cue) ? cue[0] : cue.start);
      const nextStart = i + 1 < cues.length ? Number(Array.isArray(cues[i + 1]) ? cues[i + 1][0] : cues[i + 1].start) : totalDur;
      const end = Math.min(nextStart - 0.15, Number(Array.isArray(cue) ? cue[1] : cue.end));
      const text = Array.isArray(cue) ? cue[2] : cue.text;
      const spoken = toSpokenText(text);
      const rawWav = join(tmpDir, `seg_${i}_raw.wav`);
      const fitWav = join(tmpDir, `seg_${i}.wav`);
      const dur = await synthesizeSegment(cfg, model, opts.voice, opts.style, spoken, rawWav);
      const slot = Math.max(0.8, end - start);
      let finalDur = dur;
      if (dur > slot) {
        const tempo = Math.min(1.22, +(dur / slot).toFixed(3));
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', rawWav, '-af', `atempo=${tempo}`, fitWav]);
        finalDur = wavDurationSec(fitWav);
        console.log(`seg ${i + 1}/${cues.length} [${start}..${end}s]: raw ${dur.toFixed(2)}s -> atempo=${tempo}x (${finalDur.toFixed(2)}s)`);
      } else {
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', rawWav, '-c:a', 'copy', fitWav]);
        console.log(`seg ${i + 1}/${cues.length} [${start}..${end}s]: ${dur.toFixed(2)}s (fits in ${slot.toFixed(2)}s)`);
      }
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
    console.log(`wrote synced voice track: ${outPath} (${totalDur}s, provider=${cfg.provider}, voice=${opts.voice}, model=${model})`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
