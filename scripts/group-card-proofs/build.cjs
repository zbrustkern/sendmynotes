const { createHash, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const root = path.resolve(__dirname, '../..');
const proposal = path.join(root, 'docs/proposals/2026-11-30-group-sender');
// The design-review branch predates the wedding font release. Use its verified
// assets when this checkout lacks them. Both paths work without network access.
const weddingRelease = '63887a56eb227f47675fe77193d75f7859677f50';
const weddingEvidence = 'docs/evidence/handwrytten-wedding-fonts-2026-11-20.json';

async function readProjectFile(relativePath) {
  try {
    return await fs.readFile(path.join(root, relativePath));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    try {
      return execFileSync('git', ['show', weddingRelease + ':' + relativePath], {
        cwd: root, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 2 * 1024 * 1024,
      });
    } catch {
      throw new Error('Missing ' + relativePath + '. Build in the wedding release checkout or fetch its pinned revision.');
    }
  }
}

const legacyStyles = [
  ['hwChase', 'Charming Chase'], ['hwKate', 'Carefree Kate'],
  ['hwAdam', 'Executive Adam'], ['hwCharity', 'Chill Charity'],
];

const nearLimit = {
  greeting: 'Dear Morgan and Jules,',
  body: 'We still talk about that afternoon by the lake. When the wind picked up, everyone chased the paper napkins while you held on to the blue picnic bowl. Seeing all our families around one table meant a great deal to us. We hope these few lines bring the afternoon back to you as clearly as it comes back to us. There will be a place for you at the same table next summer, with enough room for everyone.',
  signoff: 'With love,\nAlex and Sam',
};
const weddingSpecimens = [
  {
    id: 'short', label: 'Short personal note', purpose: 'Check the greeting, signature and space around a short note.',
    expected: 'inspect', greeting: 'Dear Robin,', body: 'Thank you for saving us a seat at the picnic. We loved catching up under the old oak tree.', signoff: 'With love,\nAlex',
  },
  {
    id: 'near-limit', label: 'Near the 450-character limit', purpose: 'Compare where wide letters wrap and whether the final signature stays on the panel.',
    expected: 'inspect', ...nearLimit,
  },
  {
    id: 'hard-breaks', label: 'Deliberate line breaks', purpose: 'Compare the written lines, blank lines and descenders. The final word should be Sunday.',
    expected: 'inspect', greeting: 'Dear Émilie,', body: 'Magnolias by the window\nWarm bread on the table\nYellow roses in the blue jug\n\nWe remember every detail.', signoff: 'See you on Sunday',
  },
  {
    id: 'overflow', label: 'Over the character limit', purpose: 'Negative control for the complete message length. Keep it in local review.',
    expected: 'block', ...nearLimit, body: nearLimit.body + ' We miss you.',
  },
  {
    id: 'unsupported', label: 'Unsupported pen glyph', purpose: 'Negative control for the emoji in the message. Keep the original text visible for correction.',
    expected: 'block', greeting: 'Dear Robin,', body: 'We loved the picnic ☀️ and hope to see you again.', signoff: 'Love,\nAlex',
  },
];

const profiles = [
  { id: 'corporate', label: 'Corporate notes', styleIds: ['hwDavid', 'hwAdam', 'hwWill'] },
  { id: 'wedding', label: 'Wedding thank-yous', styleIds: ['hwAnita', 'hwSeraphim', 'hwJenna'] },
  { id: 'kids', label: 'Kids’ birthday thank-yous', styleIds: ['hwKate', 'hwCaitlin', 'hwChase'] },
];

const corporateNotes = {
  short: ['Hi Jordan,', 'Thank you for showing me around your office. I appreciated hearing what your team hopes to do next.', 'Best,\nCasey'],
  'near-limit': ['Hello Morgan and Alex,', 'Thank you for making time for our team on Wednesday. Your comments about how the offices share information gave us plenty to think about. I have written down the questions you raised about timing, ownership and training. I will bring those notes to our next conversation so we can give each point the attention it deserves. I appreciate the chance to learn how your team works.', 'Best regards,\nCasey Reed\nAccount Executive'],
  'hard-breaks': ['Hello Émilie,', 'I took three things from our meeting:\nWider access\nMeaningful training\nWeekly feedback', 'With thanks,\nCasey W. Reed\nRegional Account Executive'],
};
const birthdayNotes = {
  short: ['Dear Max,', 'Thank you for the blue kite and for playing tag at my birthday party. I flew it with Dad on Sunday!', 'Love,\nJamie'],
  'near-limit': ['Dear Aunt Mo and Uncle Ray,', 'Thank you for the telescope you brought to my birthday party. Dad and I carried it outside on Saturday and I spotted the moon before he did. I drew a picture of the craters and put it on the fridge. Next time you visit we can look for the brightest stars together. I saved a paper crown for you and the last blue balloon is still floating in my room. Thank you for celebrating with me.', 'Love,\nJamie and Dad'],
  'hard-breaks': ['Dear Zoë,', 'My favorite birthday things:\nYour rocket ship drawing\nThe purple party hat\nAnd YOU!', 'Your friend,\nJamie\n(with a little help from Dad)'],
};

function samplesFor(profileId, notes) {
  return weddingSpecimens.map(sample => {
    if (!notes) return { ...sample, profileId };
    const over = sample.id === 'overflow', glyph = sample.id === 'unsupported';
    const [greeting, body, signoff] = notes[over ? 'near-limit' : glyph ? 'short' : sample.id];
    return {
      ...sample, profileId, greeting, signoff,
      body: body + (over ? ' I wanted to add one more thing before signing off.' : glyph ? ' ☀️' : ''),
      purpose: sample.id === 'hard-breaks' ? 'Inspect every intentional break, blank line and signature line.' : sample.purpose,
    };
  });
}
const specimens = [...samplesFor('corporate', corporateNotes), ...samplesFor('wedding'), ...samplesFor('kids', birthdayNotes)];

function noteText(specimen) {
  return [specimen.greeting, specimen.body, specimen.signoff].filter(Boolean).join('\n\n');
}

function dataUrl(mime, buffer) {
  return 'data:' + mime + ';base64,' + buffer.toString('base64');
}

function diagnosticFront(format) {
  const width = Math.round(format.widthIn * 300);
  const height = Math.round(format.heightIn * 300);
  const middle = Math.round(height / 2);
  const name = format.id === 'portrait' ? 'Portrait' : 'Landscape';
  // These intentional corner labels belong to the synthetic stationery. They
  // make a 180-degree flip, clipping or an unwanted automatic crop obvious.
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="#f3efe4"/>
    <rect x="0" y="0" width="100%" height="44" fill="#2b5947"/>
    <circle cx="108" cy="108" r="24" fill="#2b5947"/>
    <g fill="#203c31" font-family="Arial,sans-serif" font-size="33">
      <text x="158" y="120">TOP LEFT</text>
      <text x="${width-82}" y="120" text-anchor="end">TOP RIGHT · 2</text>
      <text x="82" y="${height-85}">LOWER LEFT · 3</text>
      <text x="${width-82}" y="${height-85}" text-anchor="end">4 · LOWER RIGHT</text>
    </g>
    <g text-anchor="middle" fill="#203c31"><text x="${width/2}" y="${middle-64}" font-family="Arial,sans-serif" font-size="32" letter-spacing="7">SENDMYNOTES PROOF</text>
    <text x="${width/2}" y="${middle+52}" font-family="Georgia,serif" font-size="106">${name} A2</text>
    <text x="${width/2}" y="${middle+134}" font-family="Arial,sans-serif" font-size="34">This edge belongs at the top ↑</text></g>
    <rect x="${width-48}" y="${height-48}" width="48" height="48" fill="#a1533b"/>
  </svg>`);
}

async function makeFormat(id, dimensionId, widthIn, heightIn) {
  const format = { id, dimensionId, widthIn, heightIn, label: id === 'landscape' ? 'Landscape' : 'Portrait' };
  const width = Math.round(widthIn * 300);
  const height = Math.round(heightIn * 300);
  const front = await sharp(diagnosticFront(format)).withMetadata({ density: 300 }).png().toBuffer();
  let back;
  if (id === 'portrait') {
    back = await fs.readFile(path.join(root, 'public/aster-blanche-backplate.png'));
  } else {
    const svg = await fs.readFile(path.join(proposal, 'landscape-back.svg'), 'utf8');
    // Use explicit pixels for librsvg. The editable proof uses inches for print.
    const sized = svg.replace('width="5.5in" height="4.25in"', 'width="1650" height="1275"');
    back = await sharp(Buffer.from(sized)).withMetadata({ density: 300 }).png().toBuffer();
  }
  const backSize = await sharp(back).metadata();
  if (backSize.width !== width || backSize.height !== height) throw new Error('Unexpected trim for ' + id + ' back.');
  return { ...format, front: dataUrl('image/png', front), back: dataUrl('image/png', back) };
}

async function buildProofData() {
  const records = JSON.parse((await readProjectFile(weddingEvidence)).toString('utf8')).fonts;
  const catalog = records.map(f => ({ id: f.id, label: f.font_label, displayName: f.display_name }));
  for (const [id, label] of legacyStyles) {
    if (!catalog.some(style => style.id === id)) catalog.push({ id, label, displayName: label });
  }
  const styles = await Promise.all(catalog.map(async style => ({
    ...style, fontFamily: style.id,
    fontData: dataUrl('font/ttf', await readProjectFile('public/fonts/' + style.id + '.ttf')),
  })));
  const formats = await Promise.all([makeFormat('portrait', 4, 4.25, 5.5), makeFormat('landscape', 3, 5.5, 4.25)]);
  const payload = { formats, styles, profiles, specimens };
  const version = createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
  // Keep the names of the original saved supplier designs stable when only
  // notes or fonts change. The publisher also hashes both actual face PNGs.
  return { version, designVersion: '509a1dd30d4f17e6', ...payload };
}

async function buildProofbook(outputPath = path.join(proposal, 'proofbook.html')) {
  const template = await fs.readFile(path.join(__dirname, 'proofbook.html'), 'utf8');
  const marker = '__PROOF_DATA__';
  if (template.split(marker).length !== 2) throw new Error('Expected one proof-data placeholder.');
  const payload = await buildProofData();
  try {
    const receipt = JSON.parse(await fs.readFile(path.join(proposal, 'saved-designs.json'), 'utf8'));
    const { designName } = require('./publish.cjs');
    if (payload.formats.every(format => receipt.cards.some(card => card.id === format.id && card.name === designName(payload, format)))) {
      payload.supplier = receipt;
      for (const format of payload.formats) {
        const images = {};
        for (const face of ['front','back','inside']) {
          try {
            const file = path.join(proposal, 'supplier-proofs', format.id + '-' + face + '.png');
            images[face] = dataUrl('image/png', await fs.readFile(file));
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
          }
        }
        format.supplierImages = images;
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  const file = path.resolve(outputPath);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, template.replace(marker, () => json), { flag: 'wx' });
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return file;
}

module.exports = { buildProofData, buildProofbook, noteText };
if (require.main === module) {
  buildProofbook(process.argv[2]).then(file => console.log('Proofbook: ' + file)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
