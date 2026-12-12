// Every shipped scene (examples/*.json and the skill's worked examples) must match the schema,
// normalize without errors, and resolve every country and city. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import { sceneSchema } from '../src/schema.js';
import { normalizeScene } from '../src/scene.js';
import { findCity, loadRegions, prepareCountry, resolveHighlights } from '../src/geo.js';

const root = new URL('../', import.meta.url);
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(sceneSchema);

async function scenes() {
  const out = [];
  for (const f of (await readdir(new URL('examples/', root))).filter((f) => f.endsWith('.json'))) {
    out.push([`examples/${f}`, JSON.parse(await readFile(new URL(`examples/${f}`, root), 'utf8'))]);
  }
  const md = await readFile(new URL('skills/mapcast/references/examples.md', root), 'utf8');
  let title = '';
  for (const block of md.split('\n## ').slice(1)) {
    title = block.split('\n')[0];
    const json = block.match(/```json\n([\s\S]*?)```/);
    if (json) out.push([`examples.md: ${title}`, JSON.parse(json[1])]);
  }
  return out;
}

for (const [name, scene] of await scenes()) {
  test(name, async () => {
    assert.ok(validate(scene), JSON.stringify(validate.errors, null, 2));
    const s = normalizeScene(scene);
    const { matched } = await resolveHighlights(s.highlights, s.pov);
    for (const [i, h] of s.highlights.entries()) {
      const c = prepareCountry(matched[i]);
      if (h.capital) assert.ok(await findCity(c.code, h.capital, c.region), `no city "${h.capital}" in ${h.region ?? h.country}`);
    }
  });
}

test('schema rejects unknown fields and bad values', () => {
  assert.equal(validate({ highlights: [{ country: 'India', colour: 'red' }] }), false);
  assert.equal(validate({ highlights: [{ country: 'India', style: 'neon' }] }), false);
  assert.equal(validate({ aspect: '16:9' }), false);
});

test('India borders remain hard-locked across all POV overrides and regions', async () => {
  for (const pov of ['default', 'pak', 'chn', 'auto']) {
    const s = normalizeScene({ pov, highlights: [{ country: 'India' }] });
    assert.equal(s.pov, 'ind');
    const { matched } = await resolveHighlights(s.highlights, pov);
    const pts = matched[0].geometry.coordinates.flat(matched[0].geometry.type === 'Polygon' ? 1 : 2);
    assert.ok(Math.max(...pts.map((p) => p[1])) > 36.5, `India maxLat clipped for pov=${pov}`);
  }
  const soloChina = await resolveHighlights([{ country: 'China' }], 'auto');
  const indFromAll = soloChina.all.find((f) => f.properties.ADM0_A3 === 'IND');
  const pts = indFromAll.geometry.coordinates.flat(indFromAll.geometry.type === 'Polygon' ? 1 : 2);
  assert.ok(Math.max(...pts.map((p) => p[1])) > 36.5, 'Solo China highlight clipped neighboring India');

  const regs = await loadRegions();
  assert.equal(regs.some((r) => r.properties.adm0_a3 === 'PAK' && /azad|northern|kashmir|gilgit/i.test(r.properties.name || '')), false);
  await assert.rejects(() => resolveHighlights([{ country: 'India', region: 'Ladakh' }]), /official undivided India borders/);
});

test('disclaimer schema and normalization accept boolean and object forms', () => {
  assert.ok(validate({ highlights: [{ country: 'India' }], disclaimer: true }));
  assert.ok(validate({ highlights: [{ country: 'India' }], disclaimer: { title: 'Notice', text: 'Custom copy', footer: 'legal@wegenz.in', dur: 4, color: 'saffron' } }));
  assert.deepEqual(normalizeScene({ highlights: [{ country: 'India' }], disclaimer: true }).disclaimer, {});
});
