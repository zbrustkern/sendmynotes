// Capture only the two synthetic dashboard proofs. The account credential is used solely on cards/view.
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { randomUUID } = require('node:crypto');
const proposal = path.resolve(__dirname, '../../docs/proposals/2026-11-30-group-sender');
const fixtures = {
  portrait: { id: 471270, name: 'SMN Proof portrait 93091418baa4', width: 4.25, height: 5.5 },
  landscape: { id: 471271, name: 'SMN Proof landscape 10454bfcad7b', width: 5.5, height: 4.25 },
};
const allowedCdnOrigins = new Set(['https://cdn.handwrytten.com', 'https://d3e924qpzqov0g.cloudfront.net']);

async function capture() {
  const key = process.env.HANDWRYTTEN_API_KEY;
  if (!key) throw Error('HANDWRYTTEN_API_KEY is required for these account-owned proof images.');
  const receipt = JSON.parse(await fs.readFile(path.join(proposal, 'saved-designs.json'), 'utf8'));
  if (receipt.cards.length !== 2 || new Set(receipt.cards.map(card => card.id)).size !== 2) throw Error('Unexpected fixture receipt.');
  const thumbnails = [];
  for (const entry of receipt.cards) {
    const expected = fixtures[entry.id];
    if (!expected || entry.cardId !== expected.id || entry.name !== expected.name) throw Error('Unexpected fixture in receipt.');
    const lookup = await fetch(`https://api.handwrytten.com/v2/cards/view?card_id=${expected.id}`, {
      headers: { Authorization: key, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(25000),
    });
    if (!lookup.ok) throw Error(`Handwrytten card lookup returned HTTP ${lookup.status}.`);
    const { status, card } = await lookup.json();
    if (status !== 'ok' || Number(card?.id) !== expected.id || card.name !== expected.name ||
        Number(card.closed_width) !== expected.width || Number(card.closed_height) !== expected.height) throw Error('Card ID, name or trim differs from the saved proof.');
    const geometry = Object.fromEntries(['width', 'height', 'characters', 'font_size', 'margin_top', 'margin_right', 'margin_bottom', 'margin_left'].map(k => [k, card[k] == null ? null : Number(card[k])]));
    console.log(entry.id + ' catalog geometry ' + JSON.stringify(geometry));
    for (const side of ['front', 'back', 'inside']) {
      const raw = card.images?.[side]?.[0]?.image;
      if (!raw) throw Error(`Supplier has no ${entry.id} ${side} preview.`);
      const url = new URL(raw);
      if (!allowedCdnOrigins.has(url.origin) || url.username || url.password) throw Error('Preview is outside the supplier’s documented image CDN.');
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(25000) });
      if (!response.ok) throw Error(`Supplier image ${entry.id} ${side} returned HTTP ${response.status}.`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const source = sharp(bytes, { limitInputPixels: 40_000_000 });
      const metadata = await source.metadata();
      if (!['png','jpeg','webp'].includes(metadata.format)) throw Error('Supplier returned an unexpected image type.');
      const rendered = await source.resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
      thumbnails.push({ filename: `${entry.id}-${side}.png`, bytes: rendered.data, width: rendered.info.width, height: rendered.info.height });
    }
  }
  const output = path.join(proposal, 'supplier-proofs');
  await fs.mkdir(output, { recursive: true });
  for (const image of thumbnails) {
    const dest = path.join(output, image.filename);
    const staging = `${dest}.${randomUUID()}.tmp`;
    await fs.writeFile(staging, image.bytes, { flag: 'wx' });
    await fs.rename(staging, dest);
    console.log(`${image.filename} ${image.width} × ${image.height}`);
  }
}
if (require.main === module) capture().catch(error => { console.error(error.message); process.exitCode = 1; });
