import {normalizeCountryCode, validateMailingAddress} from "../mailing-destinations";
import type {WeddingAddress, WeddingHousehold} from "./domain";
import type {WeddingImportRow} from "./import-contract";

export const greetingName = (value:string) => value.trim().replace(/^dear\s+/i, "").replace(/,+$/, "").trim();
export const validUsZip = (value:string) => /^\d{5}(-\d{4})?$/.test(value.trim());

// Suggestions are displayed to the sender before confirmation. Never alter the envelope.
export function suggestGreetingName(label:string):string {
  const name = greetingName(label).replace(/\s+/g," ");
  if (!name || name.length > 150 || /[\d@<>{}\[\],;:/\r\n]/.test(label) ||
      /^(?:and\b|&)|(?:\band|&|[+])$/i.test(name)) return "";
  if (/\bfamily$/i.test(name)) return name.replace(/^the\s+/i, "");
  const formal = name.match(/^(mr\.? (?:&|and) mrs\.?) (?:\S+ )?(\S+)$/i);
  if (formal) return formal[1] + " " + formal[2];
  if (/^mr\.? (?:&|and) mrs\.? /i.test(name) || /\b(?:jr|sr|ii|iii|iv)\.?$/i.test(name)) return "";
  const parts = name.split(/ (\band\b|&) /i);
  if (parts.length > 3) return "";
  const greeting:string[] = [];
  for (const [index,part] of parts.entries()) {
    if (index % 2) { greeting.push(part); continue; }
    const words = part.split(" ");
    if (!words.every(w=>/^[\p{L}\p{M}.'’\-]+$/u.test(w))) return "";
    if (/^(aunt|uncle|grandma|grandpa|auntie|aunty|nana)$/i.test(words[0]))
      greeting.push(words.slice(0,2).join(" "));
    else if (/^(mr|mrs|ms|mx|dr|prof|rev)\.?$/i.test(words[0]) || words.length > 2)
      greeting.push(part);
    else greeting.push(words[0]);
  }
  return greeting.join(" ");
}

export function usCandidate(address:WeddingAddress) {
  return !address.country && validUsZip(address.zip) && !!address.state.trim() &&
    validateMailingAddress({...address,street1:address.address1, country:"US"}).valid;
}

export function recipientKey(name:string, a:WeddingAddress) {
  if (!name.trim() || !a.address1.trim() || !a.city.trim() || !a.zip.trim()) return "";
  const country = normalizeCountryCode(a.country) || (usCandidate(a) ? "US" : a.country);
  return JSON.stringify([name,a.address1,a.address2,a.city,a.state,a.zip,country]
    .map(value => value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ")));
}

export function importAddress(row:WeddingImportRow):WeddingAddress {
  return {address1:row.street1,address2:row.street2,city:row.city,state:row.state,zip:row.zip,country:row.country};
}

export function reviewImport(rows:WeddingImportRow[], prior:Pick<WeddingHousehold,"address"|"envelopeName"|"sourceHouseholdId">[], includeUS:boolean) {
  const keys = new Set(prior.map(r=>recipientKey(r.envelopeName,r.address)).filter(Boolean));
  const seenInFile = new Set<string>();
  const ids = new Set(prior.map(r=>r.sourceHouseholdId).filter(Boolean));
  const occurrences = new Map<string,number>();
  for (const r of rows) occurrences.set(r.sourceId,(occurrences.get(r.sourceId) || 0)+1);
  return rows.map(source=>{
    const address=importAddress(source);
    const likelyUS=usCandidate(address);
    const country=source.country || (likelyUS && includeUS ? "US" : "");
    const insideNames=source.insideNames.trim() || (source.body.trim() ? "" : suggestGreetingName(source.envelopeName));
    const row={...source,country,insideNames};
    const key=recipientKey(row.envelopeName,importAddress(row));
    const sourceId=source.sourceId && occurrences.get(source.sourceId)===1 ? source.sourceId : source.id;
    const duplicate=!!key && seenInFile.has(key);
    const existing=!duplicate && (ids.has(sourceId) || (!!key && keys.has(key)));
    if (key) seenInFile.add(key);
    const code=normalizeCountryCode(country);
    // Explain a short ZIP without silently assigning a country.
    const invalidZip = invalidUsZip(importAddress(row));
    const addressIssue=invalidZip || !row.zip.trim() || !validateMailingAddress(row).valid;
    const needsGreeting=!insideNames && !row.body.trim();
    const status=duplicate ? "Duplicate in file" : existing ? "Already in project — preserved" :
      ["New",addressIssue ? "Needs address" : "", needsGreeting ? "Needs greeting" : ""].filter(Boolean).join(" · ");
    return {row,likelyUS,existing,duplicate,addressIssue,invalidZip,status,
      international:!!code && code!=="US" && !addressIssue};
  });
}

// A missing country must not hide the more actionable short-ZIP error after save.
export function invalidUsZip(address:WeddingAddress) {
  const code=normalizeCountryCode(address.country);
  const usRegion=!address.country && !!address.state.trim() && validateMailingAddress({
    ...address, street1:address.address1, zip:"00000", country:"US",
  }).valid;
  return (code==="US" || usRegion) && !validUsZip(address.zip);
}
