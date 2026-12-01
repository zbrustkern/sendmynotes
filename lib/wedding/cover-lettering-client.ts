import * as opentype from 'opentype.js';
import { createLetteringRenderer } from '../upload/lettering-renderer';

let fonts: {playful: opentype.Font; serif: opentype.Font};
let loading: Promise<void> | undefined;

async function fetchFont(path: string) {
  const response = await fetch('/fonts/cover-lettering/' + path);
  if (!response.ok) throw new Error('Lettering preview unavailable.');
  return opentype.parse(await response.arrayBuffer());
}

export function loadCoverLettering(): Promise<void> {
  return loading ??= Promise.all([fetchFont('fredoka.woff'), fetchFont('dm-serif-display.woff')])
    .then(([playful, serif]) => { fonts = {playful, serif}; })
    .catch(error => { loading = undefined; throw error; });
}

export const {layoutTreatment, renderLetteringSvg} = createLetteringRenderer(
  treatment => treatment === 'classic-serif' ? fonts.serif : fonts.playful,
);
