import {recipientKey, importAddress} from './recipient-review';
import type {WeddingImportRow} from './import-contract';
import {newWeddingHousehold, resolveWeddingNote, type WeddingProject} from './domain';

export const explicitSalutation = (value:string) => /^(?:dear|hi|hello|hey|to|dearest)\s+\S/i.test(value.trim());
export function importedGreeting(value:string) {
  const name=value.trim();
  return !name ? '' : explicitSalutation(name) ? name : `Dear ${name.replace(/,+$/, '')},`;
}

// Keep the original letter together. Only an explicit choice can replace its
// salutation; no migration or reinterpretation is applied to saved households.
export function importWording(row:WeddingImportRow) {
  const body=row.body.replace(/\r\n?/g,'\n').trim();
  const embedded=body.match(/^((?:dear|hi|hello|hey|to|dearest)\s+[^\n,!:]+(?:[,!:]|(?=\n)))(?:[ \t]*\n*|[ \t]+)/i);
  const supplied=importedGreeting(row.insideNames);
  const conflict=!!embedded && !!supplied && embedded[1].trim()!==supplied;
  const letter=row.messageMode==='letter' || (!row.messageMode && !!embedded);
  const ownClosing=/(?:^|\n)(?:love|warmly|sincerely|cheers|best(?: wishes| regards)?|with (?:love|gratitude)|thank you|thanks)[,!]?\s*\n\S/i.test(body);
  const resolvedBody=!letter && embedded ? body.slice(embedded[0].length) : body;
  return {
    conflict:conflict && !row.messageMode,
    greeting:letter ? '' : embedded && !supplied ? embedded[1].trim() : explicitSalutation(row.insideNames) ? supplied : null,
    insideName:row.insideNames.trim().replace(/,+$/, ''),
    bodyOverride:resolvedBody || null,
    signOffOverride:letter || row.closingMode==='included' || (!row.closingMode && ownClosing) ? '' : null,
  };
}

export function importNotePreview(row:WeddingImportRow, project:WeddingProject) {
  return resolveWeddingNote(project, {...newWeddingHousehold(row.id), ...importWording(row), insideNameConfirmed:!!row.insideNames.trim()});
}

export function incomingDetailsDiffer(row:WeddingImportRow, prior:Pick<import('./domain').WeddingHousehold,
  'envelopeName'|'insideName'|'gift'|'bodyOverride'|'address'> & {greeting?:string|null;signOffOverride?:string|null}) {
  const wording=importWording(row);
  return prior.envelopeName!==row.envelopeName || prior.gift!==row.gift ||
    (prior.greeting ?? importedGreeting(prior.insideName)) !== (wording.greeting ?? importedGreeting(wording.insideName)) ||
    (prior.bodyOverride || '') !== (wording.bodyOverride || '') ||
    (prior.signOffOverride ?? null) !== wording.signOffOverride ||
    recipientKey(prior.envelopeName,prior.address) !== recipientKey(row.envelopeName,importAddress(row));
}
