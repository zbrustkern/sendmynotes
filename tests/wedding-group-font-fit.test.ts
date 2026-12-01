import assert from 'node:assert/strict';
import { analyzeHandwryttenFit } from '../lib/handwrytten-text-policy';

// Exercise the customer's proof specimens through the same fit check used at checkout.
const { buildProofData, noteText } = require('../scripts/group-card-proofs/build.cjs');

async function run() {
  const { profiles, formats, styles, specimens } = await buildProofData();
  let cases = 0;
  for (const profile of profiles) {
    for (const format of formats) {
      for (const font of styles) {
        for (const specimen of specimens.filter((s: {profileId: string}) => s.profileId === profile.id)) {
          const words = noteText(specimen);
          const fit = analyzeHandwryttenFit(words, font.id, format.id);
          const id = [profile.id, format.id, font.id, specimen.id].join('/');
          assert.equal(fit.fontId, font.id, id);
          assert.equal(fit.maxLines, format.id === 'landscape' ? 8 : 11, id);
          assert.equal(fit.previewLines.join('').replace(/\s/g, ''), fit.normalizedText.replace(/\s/g, ''), id);
          if (specimen.id === 'unsupported') assert.equal(fit.status, 'unsupported_chars', id);
          if (specimen.id === 'overflow') assert.equal(fit.status, 'overflow', id);
          if (specimen.id === 'short') assert.ok(fit.fits, id);
          cases++;
        }
        const nineLines = Array(9).fill('Renée').join('\n');
        assert.equal(analyzeHandwryttenFit(nineLines, font.id, format.id).fits, format.id === 'portrait');
      }
    }
  }
  assert.equal(cases, 420);
  console.log('Passed 420 suite, orientation, handwriting and specimen combinations.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
