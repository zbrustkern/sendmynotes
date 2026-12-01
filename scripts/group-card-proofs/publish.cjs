// Save disposable QA artwork to My Custom Cards. The only writes are to the design library.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const LIBRARY = 'https://app.handwrytten.com/cards';
const ROOT = 'https://api.handwrytten.com/v2/cards/';
const DIMENSIONS = { portrait: 4, landscape: 3 };

function positiveId(value) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('The supplier did not return a valid ID.');
  return number;
}

function supplier(apiKey, fetchImpl) {
  async function request(resource, options = {}) {
    const response = await fetchImpl(ROOT + resource, {
      ...options,
      redirect: 'error',
      headers: { Authorization: apiKey, Accept: 'application/json', ...options.headers },
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`Handwrytten ${resource.split('?')[0]} returned HTTP ${response.status}.`);
    const data = await response.json();
    if (String(data.status).toLowerCase() !== 'ok') throw new Error(`Handwrytten declined ${resource.split('?')[0]}.`);
    return data;
  }
  return {
    async find(name) {
      // Filter the account's design library by exact synthetic name. No other rows are retained.
      const seen = new Set();
      const matches = new Set();
      let page = 0;
      while (!seen.has(page)) {
        seen.add(page);
        const data = await request(`list?category_id=27&with_images=0&with_detailed_images=0&page=${page}`);
        if (!Array.isArray(data.cards)) throw new Error('Unexpected response from the card library.');
        for (const card of data.cards) if (card.name === name) matches.add(positiveId(card.id));
        const pagination = data.pagination;
        if (!pagination) {
          if (data.cards.length === 0) break;
          throw new Error('The card library returned an incomplete pagination contract.');
        }
        if ([true, 1, '1', 'true'].includes(pagination.is_last)) break;
        page = Number(pagination.next);
        if (!Number.isSafeInteger(page) || page < 0 || seen.has(page)) throw new Error('Card library pagination did not advance.');
      }
      if (matches.size > 1) throw new Error(`Multiple saved designs match ${name}. Review My Custom Cards.`);
      return [...matches][0];
    },
    async upload(bytes, type, filename) {
      const body = new FormData();
      body.append('file', new Blob([bytes], { type: 'image/png' }), filename);
      body.append('type', type);
      return positiveId((await request('uploadCustomLogo', { method: 'POST', body })).id);
    },
    async create(name, dimension, cover, logo) {
      const body = { name, dimension_id: dimension, cover_id: cover, back_type: 'logo', back_logo_id: logo,
        back_align: 'center', back_vertical_align: 'center', back_size_percent: 100 };
      return positiveId((await request('createCustomCard', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).card_id);
    },
    async view(cardId, name) {
      const { card } = await request(`view?card_id=${cardId}`);
      if (!card || positiveId(card.id) !== cardId || card.name !== name) throw new Error(`Could not verify the saved design ${name}.`);
      const surfaces = {};
      for (const side of ['front', 'back', 'inside']) {
        surfaces[side] = Array.isArray(card.images?.[side]) ? card.images[side].filter(item => item?.image).length : 0;
      }
      return { surfaces, widthIn: Number(card.closed_width) || null, heightIn: Number(card.closed_height) || null,
        catalogCharacters: Number(card.characters) || null };
    },
  };
}

function bytesOf(uri) {
  if (typeof uri !== 'string' || !uri.startsWith('data:image/png;base64,')) throw new Error('Expected an embedded PNG.');
  const bytes = Buffer.from(uri.slice('data:image/png;base64,'.length), 'base64');
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) throw new Error('Invalid proof image.');
  return bytes;
}

async function publish({ proof, apiKey, journalPath, fetchImpl = fetch }) {
  if (!apiKey) throw new Error('Set HANDWRYTTEN_API_KEY for the intended design library.');
  if (!Array.isArray(proof.formats) || proof.formats.length !== 2 || new Set(proof.formats.map(f => f.id)).size !== 2 ||
      !proof.formats.every(f => Object.hasOwn(DIMENSIONS, f.id) && f.dimensionId === DIMENSIONS[f.id])) {
    throw new Error('Expected one folded portrait and one folded landscape fixture.');
  }
  const assets = proof.formats.map(f => {
    const cover = bytesOf(f.front), logo = bytesOf(f.back);
    return { id: f.id, dimension: f.dimensionId, name: designName(proof, f), cover, logo };
  });
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  const lock = `${journalPath}.lock`;
  const lockHandle = fs.openSync(lock, 'wx', 0o600);
  fs.closeSync(lockHandle);
  try {
    const journal = fs.existsSync(journalPath) ? JSON.parse(fs.readFileSync(journalPath, 'utf8')) : {};
    const credential = createHash('sha256').update('smn-proof-library:').update(apiKey).digest('hex').slice(0, 20);
    const entries = journal[credential] ??= {};
    const save = () => {
      fs.writeFileSync(`${journalPath}.pending`, JSON.stringify(journal, null, 2) + '\n', { mode: 0o600 });
      fs.renameSync(`${journalPath}.pending`, journalPath);
    };
    const api = supplier(apiKey, fetchImpl);
    const cards = [];
    for (const asset of assets) {
      const state = entries[asset.name] ??= {};
      if (!state.cardId) {
        const existingId = await api.find(asset.name);
        if (existingId) { state.cardId = existingId; save(); }
      }
      if (!state.cardId) {
        if (state.createStarted) throw new Error(`Creation of ${asset.name} was previously interrupted. Its ID is not yet visible. Review My Custom Cards before making another design.`);
        if (!state.coverId) { state.coverId = await api.upload(asset.cover, 'cover', `${asset.id}-front.png`); save(); }
        if (!state.logoId) { state.logoId = await api.upload(asset.logo, 'logo', `${asset.id}-back.png`); save(); }
        state.createStarted = true;
        save();
        state.cardId = await api.create(asset.name, asset.dimension, state.coverId, state.logoId);
        save();
      }
      const details = await api.view(positiveId(state.cardId), asset.name);
      cards.push({ id: asset.id, dimensionId: asset.dimension, name: asset.name, cardId: state.cardId, ...details });
    }
    return { version: proof.version, library: LIBRARY, cards };
  } finally { fs.unlinkSync(lock); }
}

if (require.main === module) {
  (async () => {
    if (process.argv.length !== 3 || process.argv[2] !== '--save-designs') throw new Error('Usage: node --env-file=.env.local scripts/group-card-proofs/publish.cjs --save-designs');
    const { buildProofData } = require('./build.cjs');
    const result = await publish({ proof: await buildProofData(), apiKey: process.env.HANDWRYTTEN_API_KEY,
      journalPath: path.resolve(__dirname, '../../.delivery/runs/group-card-proofs/library-journal.json') });
    console.log(JSON.stringify(result, null, 2));
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
function designName(proof, format) {
  const hash = createHash('sha256').update(`group-proof:logo100-v1:${proof.designVersion || proof.version}:${format.id}:`)
    .update(bytesOf(format.front)).update(bytesOf(format.back)).digest('hex').slice(0, 12);
  return `SMN Proof ${format.id} ${hash}`;
}
module.exports = { publish, designName };
