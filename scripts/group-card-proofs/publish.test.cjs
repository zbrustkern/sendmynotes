const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { publish } = require('./publish.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'smn-design-publish-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const format = (id, dimensionId) => ({ id, dimensionId, front: 'data:image/png;base64,iVBORw0KGgo=', back: 'data:image/png;base64,iVBORw0KGgo=' });
  const proof = { version: 'qa', formats: [format('portrait', 4), format('landscape', 3)] };
  const cards = new Map();
  const writes = [];
  let interruptAtCreate = false;
  let hideCards = false;
  let next = 80;
  const fetchImpl = async (url, options) => {
    assert.equal(options.headers.Authorization, 'test-key');
    const remote = new URL(url);
    assert.equal(remote.origin, 'https://api.handwrytten.com');
    const endpoint = remote.pathname.slice('/v2/cards/'.length);
    const ok = payload => Response.json({ status: 'ok', ...payload });
    if (endpoint === 'list') {
      assert.equal(remote.searchParams.get('category_id'), '27');
      return ok({ cards: hideCards ? [] : [...cards.values()], pagination: { is_last: true } });
    }
    if (endpoint === 'view') {
      const card = cards.get(Number(remote.searchParams.get('card_id')));
      return ok({ card: { ...card, closed_width: 5.5, closed_height: 4.25, characters: 450, images: { back: [{image:'synthetic'}] } } });
    }
    assert.equal(options.method, 'POST');
    if (endpoint === 'uploadCustomLogo') {
      writes.push(options.body.get('type'));
      assert.equal(options.body.get('file').type, 'image/png');
      return ok({ id: next++ });
    }
    assert.equal(endpoint, 'createCustomCard');
    const design = JSON.parse(options.body);
    assert.deepEqual(Object.keys(design).sort(), ['name','dimension_id','cover_id','back_type','back_logo_id','back_align','back_vertical_align','back_size_percent'].sort());
    writes.push(design.dimension_id);
    const id = next++;
    cards.set(id, { id, name: design.name });
    if (interruptAtCreate) { interruptAtCreate = false; throw Error('supplier response lost'); }
    return ok({ card_id: id });
  };
  const journalPath = path.join(directory, 'journal.json');
  return { run: () => publish({ proof, apiKey: 'test-key', journalPath, fetchImpl }), writes, journalPath,
    interrupt() { interruptAtCreate = true; }, hide(value) { hideCards = value; } };
}

test('saves exactly two designs and reuses them across retries and a fresh local journal', async t => {
  const f = fixture(t);
  const first = await f.run();
  assert.deepEqual(f.writes, ['cover','logo',4,'cover','logo',3]);
  assert.equal(first.cards[1].surfaces.back, 1);
  assert.deepEqual(await f.run(), first);
  fs.unlinkSync(f.journalPath);
  assert.deepEqual(await f.run(), first);
  assert.equal(f.writes.length, 6);
});

test('ambiguous creation waits for the same named design to be visible', async t => {
  const f = fixture(t);
  f.interrupt();
  await assert.rejects(f.run, /response lost/);
  f.hide(true);
  await assert.rejects(f.run, /previously interrupted/);
  assert.equal(f.writes.length, 3);
  f.hide(false);
  const recovered = await f.run();
  assert.equal(recovered.cards.length, 2);
  assert.deepEqual(f.writes, ['cover','logo',4,'cover','logo',3]);
});
