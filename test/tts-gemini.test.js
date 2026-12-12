import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chooseSplitBoundaries, detectSilences, synthesizeSegment, toSpokenText } from '../scripts/tts-gemini.mjs';

test('toSpokenText formats acronyms, percentages, and decimals cleanly for speech', () => {
  const out = toSpokenText('Nearly 80% squeeze to 2.8 km past INS Baaz while Su-30MKIs watch the LAC.');
  assert.match(out, /80 percent/);
  assert.match(out, /2 point 8/);
  assert.match(out, /I N S Bahz/);
  assert.match(out, /Sukhoi thirty M K Is/);
  assert.match(out, /L A C/);
});

test('chooseSplitBoundaries uses silence pauses guided by spoken character weights', () => {
  const lines = [
    'Short opening cue here.',
    'Much longer middle documentary explanation covering Malacca and Andaman.',
    'Final summary sentence.',
  ];
  const spans = chooseSplitBoundaries(lines, 10.0, [
    { start: 1.9, end: 2.7, mid: 2.3, dur: 0.8 },
    { start: 4.9, end: 5.2, mid: 5.05, dur: 0.3 }, // minor breath
    { start: 7.4, end: 8.4, mid: 7.9, dur: 1.0 },
  ]);
  assert.equal(spans.length, 3);
  assert.equal(spans[0][1], 2.3);
  assert.equal(spans[1][0], 2.3);
  assert.equal(spans[1][1], 7.9);
  assert.equal(spans[2][0], 7.9);
  assert.equal(spans[2][1], 10.0);
});

test('detectSilences splits synthetic multi-cue WAV cleanly with zero API calls', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mapcast-tts-test-'));
  try {
    const wav = join(dir, 'synth.wav');
    // 1.2s tone + 0.9s silence + 1.4s tone + 0.9s silence + 1.0s tone = 5.4s
    execFileSync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.2',
      '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono:d=0.9',
      '-f', 'lavfi', '-i', 'sine=frequency=520:duration=1.4',
      '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono:d=0.9',
      '-f', 'lavfi', '-i', 'sine=frequency=600:duration=1.0',
      '-filter_complex', '[0:a][1:a][2:a][3:a][4:a]concat=n=5:v=0:a=1[a]',
      '-map', '[a]', wav,
    ]);
    const { total, gaps } = detectSilences(wav, -34, 0.45);
    assert.ok(total > 5.0 && total < 5.8);
    assert.equal(gaps.length, 2);
    const spans = chooseSplitBoundaries(['First line.', 'Second line.', 'Third line.'], total, gaps);
    assert.equal(spans.length, 3);
    assert.ok(spans[0][1] > 1.2 && spans[0][1] < 2.1);
    assert.ok(spans[1][1] > 3.5 && spans[1][1] < 4.4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('synthesizeSegment falls back from 429 primary model to gemini-3.8-flash-lite-tts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mapcast-tts-429-'));
  const origFetch = globalThis.fetch;
  try {
    const sampleWav = join(dir, 'sample.wav');
    const outWav = join(dir, 'out.wav');
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', sampleWav]);
    const wavBytes = readFileSync(sampleWav);
    const tried = [];
    globalThis.fetch = async (_url, opts) => {
      const body = JSON.parse(opts.body);
      tried.push(body.model);
      if (tried.length === 1) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response(wavBytes, { status: 200, headers: { 'content-type': 'audio/wav' } });
    };
    const dur = await synthesizeSegment(
      { provider: 'openrouter', key: 'dummy-test-key' },
      'google/gemini-3.8-flash-tts',
      'Charon',
      'Narrator style',
      'Test line.',
      outWav,
    );
    assert.deepEqual(tried, ['google/gemini-3.8-flash-tts', 'google/gemini-3.8-flash-lite-tts']);
    assert.ok(dur > 0.3 && dur < 0.5);
  } finally {
    globalThis.fetch = origFetch;
    rmSync(dir, { recursive: true, force: true });
  }
});
