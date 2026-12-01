const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { buildProofData, noteText } = require('../scripts/group-card-proofs/build.cjs');
const { designName } = require('../scripts/group-card-proofs/publish.cjs');

const proof = buildProofData();
const proposal = path.resolve(__dirname, '../docs/proposals/2026-11-30-group-sender');
const decode = uri => Buffer.from(uri.split(',', 2)[1], 'base64');

test('both asymmetric fronts and matching plates use the exact supplier A2 folded trim', async () => {
  const { formats } = await proof;
  const expected = {portrait: [4, 1275, 1650], landscape: [3, 1650, 1275]};
  for (const format of formats) {
    for (const face of [format.front, format.back]) {
      const info = await sharp(decode(face)).metadata();
      assert.deepEqual([format.dimensionId, info.width, info.height], expected[format.id]);
    }
    const center = await sharp(decode(format.front)).resize(100,100,{fit:'fill'}).removeAlpha().raw().toBuffer();
    assert.notDeepEqual(center.subarray(0,3), center.subarray(-3), 'orientation marks should be asymmetric');
  }
  assert.notEqual(formats[0].back, formats[1].back);
});

test('each occasion has its own candidates and realistic briefs across both orientations and 14 font files', async () => {
  const { profiles, styles, specimens } = await proof;
  assert.deepEqual(profiles.map(p=>p.id), ['corporate','wedding','kids']);
  assert.equal(styles.length,14);
  const candidates = new Set();
  const nearNotes = new Set();
  for (const profile of profiles) {
    for (const id of profile.styleIds) {
      assert(styles.some(font=>font.id===id));
      candidates.add(id);
    }
    const cases = specimens.filter(s=>s.profileId===profile.id);
    assert.deepEqual(cases.map(s=>s.id), ['short','near-limit','hard-breaks','overflow','unsupported']);
    for (const sample of cases) {
      const text = noteText(sample);
      if (sample.id==='near-limit') {assert(text.length>=430 && text.length<=450);nearNotes.add(text);}
      if (sample.id==='hard-breaks') assert(text.split('\n').length>=7);
      if (sample.id==='overflow') assert(text.length>450);
      if (sample.id==='unsupported') assert(/\p{Extended_Pictographic}/u.test(text));
      assert.equal(sample.expected, ['overflow','unsupported'].includes(sample.id) ? 'block':'inspect');
    }
  }
  assert.equal(nearNotes.size,3);
  assert.equal(candidates.size,9);
  for (const font of styles) assert.equal(decode(font.fontData).readUInt32BE(0), 0x10000);
});

test('the published book embeds the same cases and only the saved synthetic dashboard designs', async () => {
  const data=await proof;
  const html=await readFile(path.join(proposal, 'proofbook.html'),'utf8');
  const match=html.match(/<script id="proof-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert(match);
  const rendered=JSON.parse(match[1]);
  assert.equal(rendered.version,data.version);
  assert.deepEqual(rendered.specimens,data.specimens);
  assert.equal(rendered.formats.length*rendered.styles.length*rendered.specimens.length,420);
  for (const format of data.formats) {
    const card=rendered.supplier.cards.find(c=>c.id===format.id);
    assert.equal(card.name,designName(data,format));
    assert.equal(card.dimensionId,format.dimensionId);
    const images=rendered.formats.find(f=>f.id===format.id).supplierImages;
    for (const side of ['front','back','inside']) assert.match(images[side], /^data:image\/png;base64,/);
  }
});
