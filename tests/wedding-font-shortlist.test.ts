import assert from 'node:assert/strict';
import { WEDDING_SELECTABLE_FONT_IDS } from '../lib/wedding/fonts';
import { projectPatch } from '../lib/wedding/validation';
import type { WeddingProject } from '../lib/wedding/domain';

const old = {handwriting:'hwSeraphim'} as WeddingProject;
assert.equal(projectPatch(old,{handwriting:'hwSeraphim'}).handwriting,'hwSeraphim');
for (const font of WEDDING_SELECTABLE_FONT_IDS) assert.equal(projectPatch(old,{handwriting:font}).handwriting,font);
assert.throws(()=>projectPatch(old,{handwriting:'hwJenna'}),/supported handwriting/);
assert.throws(()=>projectPatch({...old,handwriting:'hwDavid'},{handwriting:'hwSeraphim'}),/supported handwriting/);
console.log('Font shortlist accepts current choices and preserves unchanged older selections.');
