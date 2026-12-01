import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as opentype from 'opentype.js';
import type { UploadTreatment } from './contracts';
import { createLetteringRenderer } from './lettering-renderer';
export type { LayoutLine, TreatmentLayout } from './lettering-renderer';

function readFont(filename:string):opentype.Font {
  const data=readFileSync(join(process.cwd(),'lib/upload',filename));
  const exactBytes=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
  return opentype.parse(exactBytes);
}
const fonts = { playful:readFont('fredoka.woff'), serif:readFont('dm-serif-display.woff') };
const escapeXml=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
export { escapeXml };

export function getTreatmentFont(treatment: UploadTreatment): opentype.Font {
  return treatment === 'classic-serif' ? fonts.serif : fonts.playful;
}
export const {layoutTreatment, renderLetteringSvg, assertGlyphSupport} = createLetteringRenderer(getTreatmentFont);
