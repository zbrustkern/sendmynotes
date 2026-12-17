import {reviewImport,suggestGreetingName} from "../lib/wedding/recipient-review";
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {parseWeddingFile} from '../lib/wedding/import-runner';
import {inferredMapping, previewWeddingImport} from '../lib/wedding/import-preview';
import {resolveWeddingNote, weddingResolvedFields} from '../lib/wedding/domain';
import type {StudioProfileId} from '../lib/wedding/profiles';

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function main() {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(process.env.SMN_TEST_DATA_DIR, 'Use isolated local mock storage.');
  const {isFirestoreMock} = await import('../lib/firebase-admin');
  assert.ok(isFirestoreMock, 'Never run import fixtures against cloud Firestore.');
  for (const header of ['Greeting', 'Greeting name', 'Greeting name inside']) {
    assert.equal(inferredMapping([header])[header], 'insideNames');
  }
  const {importPatch} = await import('../components/wedding/PeoplePanel');
  const P = await import('../lib/wedding/project');
  const S = await import('../lib/wedding/server');

  // Read the exact public asset linked by the importer, then use the production
  // isolated parser and automatic column mapping, without a hand-built fixture.
  const component = await readFile('components/wedding/WeddingListImport.tsx', 'utf8');
  const download = component.match(/href="(\/templates\/[^\"]+\.csv)" download/);
  assert.ok(download, 'The importer must link a downloadable CSV.');
  const bytes = await readFile(path.join(process.cwd(), 'public', download[1]));
  const parsed = await parseWeddingFile(bytes, 'csv');
  const preview = previewWeddingImport(parsed, sha(bytes));
  assert.equal(preview.rows.length, 3);
  assert.equal(preview.exceptions.length, 0);
  assert.equal(preview.counts.missingAddresses, 0);
  assert.deepEqual(preview.rows.map(r => r.sourceId), ['example-001', 'example-002', 'example-003']);
  assert.equal(preview.sheets[0].mapping['Row ID'], 'sourceId');
  assert.equal(preview.sheets[0].mapping['Inside Name'], 'insideNames');
  assert.equal(preview.sheets[0].mapping['Finished Message'], 'body');
  assert.deepEqual(inferredMapping(['Stable Row ID', 'Recipient ID', 'Stable ID', 'Source ID']), {
    'Stable Row ID': 'sourceId', 'Recipient ID': 'sourceId', 'Stable ID': 'sourceId', 'Source ID': 'sourceId',
  });
  assert.equal(preview.rows[0].zip, '02108');
  assert.equal(preview.rows[0].body, '');
  const finished = 'Dear Sam and Robin,\n\nThinking of you, and the stories we shared. Hope we can catch up soon!\n\nWarmly,\nTaylor';
  assert.equal(preview.rows[1].body, finished);
  assert.equal(preview.rows[2].country, 'GB');
  assert.equal(preview.rows[2].zip, 'SW1A 1AA');
  const whitespaceBlank = {...preview.rows[0], body: ' \t\n '};
  const blankPatch = importPatch(whitespaceBlank, [whitespaceBlank]);
  assert.equal(blankPatch.body, '');
  assert.equal(blankPatch.greeting, undefined);
  assert.equal(blankPatch.signOffOverride, undefined);

  for (const profile of ['wedding', 'kids', 'corporate'] as StudioProfileId[]) {
    const {token} = await P.createWeddingProject('template_' + profile, false, {profile});
    const actor = await S.requireWeddingActor(new Request('https://studio.test/api/wedding/project', {
      headers: {'x-smn-studio': profile, cookie: S.studioCookieName(profile) + '=' + token},
    }));
    const payload = {importId: 'template_first', rows: preview.rows.map(row => importPatch(row, preview.rows))};
    assert.equal((await P.importWeddingHouseholds(actor, payload)).imported, 3);
    let state = await P.weddingState(actor);
    const shared = state.households.find(row => row.sourceHouseholdId === 'example-001')!;
    const personal = state.households.find(row => row.sourceHouseholdId === 'example-002')!;
    const paid = state.households.find(row => row.sourceHouseholdId === 'example-003')!;
    assert.equal(shared.bodyOverride, null);
    assert.equal(shared.greeting, null);
    assert.equal(shared.signOffOverride, null);
    assert.equal(weddingResolvedFields(state.project, shared).body, state.project.sharedBody);
    assert.equal(personal.bodyOverride, finished);
    assert.equal(personal.greeting, '');
    assert.equal(personal.signOffOverride, '');
    assert.equal(resolveWeddingNote(state.project, personal), finished);
    assert.equal(personal.approvedFingerprint, null, 'Imported messages still require explicit review.');
    await assert.rejects(P.approveWeddingHouseholds(actor, {
      ids: [personal.id], revisions: {[personal.id]: personal.revision},
      projectRevision: state.project.revision, mode: 'shared',
    }), {code: 'personal_review'});

    await P.saveWeddingHousehold(actor, {id: shared.id, revision: shared.revision, patch: {
      envelopeName: 'Alex Sender Correction', gift: 'Keep this manual detail',
      address: {...shared.address, address2: 'Sender-reviewed unit'},
    }});
    await P.saveWeddingHousehold(actor, {id: personal.id, revision: personal.revision, patch: {
      bodyOverride: 'Dear Sam and Robin,\n\nMy edited message.\n\nLove,\nTaylor',
    }});
    await S.weddingProjectRef(actor.projectId).collection('households').doc(paid.id).update({paidBatchId: 'fixture_paid'});
    await S.weddingProjectRef(actor.projectId).update({paidHouseholds: {[paid.id]: 'fixture_paid'}});
    state = await P.weddingState(actor);
    const protectedRows = state.households;
    assert.equal((await P.importWeddingHouseholds(actor, payload)).replay, true);

    // A changed file and row order yield new parser IDs. Stable Row IDs still
    // resolve to the original saved recipients and preserve corrections/locks.
    const changedBytes = Buffer.from(bytes.toString().replace('101 Fictional Lane', '999 Incoming Lane'));
    const changedParsed = await parseWeddingFile(changedBytes, 'csv');
    const table = changedParsed.tables[0];
    table.records = [table.records[0], ...table.records.slice(1).reverse()];
    const changed = previewWeddingImport(changedParsed, sha(changedBytes));
    assert.notEqual(changed.rows[0].id, preview.rows[2].id);
    const reimport = await P.importWeddingHouseholds(actor, {
      importId: 'template_changed', rows: changed.rows.map(row => importPatch(row, changed.rows)),
    });
    assert.equal(reimport.imported, 0);
    assert.equal(reimport.conflicts.length, 3);
    assert.deepEqual((await P.weddingState(actor)).households, protectedRows);
    await assert.rejects(P.saveWeddingHousehold(actor, {
      id: paid.id, revision: paid.revision, patch: {gift: 'Do not overwrite a purchased card'},
    }), {code: 'already_purchased'});
  }

  // Duplicate IDs stay separate in the preview and are explicitly flagged;
  // the existing review adapter gives each separate source row a safe identity.
  const duplicateBytes = Buffer.from('Row ID,Envelope Name,Inside Name,Address Line 1,City,State,Postal Code,Country\ndup,Alex Fictional,Alex,101 Fictional Lane,Boston,MA,02108,US\ndup,Alex Fictional,Alex,101 Fictional Lane,Boston,MA,02108,US\n');
  const duplicates = previewWeddingImport(await parseWeddingFile(duplicateBytes, 'csv'), sha(duplicateBytes));
  assert.equal(duplicates.rows.length, 2);
  assert.notEqual(duplicates.rows[0].id, duplicates.rows[1].id);
  assert.equal(duplicates.exceptions.length, 1);
  assert.match(duplicates.exceptions[0].reason, /Several rows use household ID dup/);
  const rows = duplicates.rows.map(row => importPatch(row, duplicates.rows));
  assert.notEqual(rows[0].sourceId, rows[1].sourceId);
  const {token} = await P.createWeddingProject('template_duplicates');
  const actor = await S.requireWeddingActor(new Request('https://studio.test/api/wedding/project', {
    headers: {cookie: S.WEDDING_COOKIE + '=' + token},
  }));
  assert.equal(reviewImport(duplicates.rows,[],true).filter(r=>r.duplicate).length,1);
  await assert.rejects(P.importWeddingHouseholds(actor,{importId:"dupe",rows}),{code:"duplicate_recipient"});
  rows[1].envelopeName="Other Fictional";
  rows[1].firstName="Other";
  assert.equal((await P.importWeddingHouseholds(actor, {importId: 'duplicates', rows})).imported, 2);
  assert.equal((await P.importWeddingHouseholds(actor, {importId: 'duplicates_again', rows})).imported, 0);
  assert.equal((await P.weddingState(actor)).households.length, 2);
  const names=["Hannah & Sam Brooks","Aunt Clara Jenkins","Mr. & Mrs. David Rivera","The Brooks Family"];
  const greetings=["Hannah & Sam","Aunt Clara","Mr. & Mrs. Rivera","Brooks Family"];
  assert.deepEqual(names.map(suggestGreetingName),greetings);
  assert.equal(suggestGreetingName("Hannah &"),"");
  const bytesUS=Buffer.from(["Name,Street,City,State,Zip,Gift",...Array.from({length:10},(_,i)=>
    [names[i%4],(101+i)+" Fictional Lane","Boston","MA","02108","scarf"].join(","))].join("\n"));
  const input=previewWeddingImport(await parseWeddingFile(bytesUS,"csv"),sha(bytesUS)).rows;
  const proposed=reviewImport(input,[],true);
  assert.equal(proposed.length,10);
  assert.ok(proposed.every(({row,addressIssue,duplicate},i)=>!addressIssue && !duplicate &&
    row.country==="US" && row.insideNames===greetings[i%4]));
  assert.equal(reviewImport([{...input[0],state:"ON",country:"CA",zip:"M5V 3L9"}],[],true)[0].row.country,"CA");
  assert.equal(reviewImport([{...input[0],zip:"0210"}],[],true)[0].row.country,"");
  assert.equal(suggestGreetingName("Mr. and Mrs. David Rivera"),"Mr. and Mrs. Rivera");
  assert.equal(suggestGreetingName("Anthony Rivera, Jr."),"");
  assert.equal(suggestGreetingName("Mr. and Mrs. Jay De Leon"),"");
  const priorAddress={address1:input[0].street1,address2:"",city:"Boston",zip:"02108",state:"MA",country:"US"};
  const mixed=reviewImport([input[0],{...input[0],id:"other"}, {...input[1],zip:"6270"},
    {...input[2],state:"ON",country:"CA",zip:"M5V 3L9"}],
    [{envelopeName:input[0].envelopeName,address:priorAddress,sourceHouseholdId:"another-file"}],true);
  assert.deepEqual(mixed.map(x=>x.status),["Already in project — preserved","Duplicate in file","New · Needs address","New"]);
  assert.ok(mixed[2].invalidZip && !mixed[2].row.country && mixed[3].international);
  const legacy=input.map(r=>importPatch(r,input));
  assert.equal((await P.importWeddingHouseholds(actor,{importId:"legacy",rows:legacy})).imported,10);
  const oldState=await P.weddingState(actor);
  const ids=oldState.households.slice(2).map(r=>r.id);
  const patch={ids,projectRevision:oldState.project.revision,country:true,greeting:true};
  assert.equal((await P.confirmSuggestions(actor,patch)).confirmed,10);
  await assert.rejects(P.confirmSuggestions(actor,patch));
  const updated=(await P.weddingState(actor)).households.slice(2);
  assert.ok(updated.every((row,i)=>row.insideName===greetings[i%4] && row.address.country==="US" &&
    row.insideNameConfirmed && row.addressConfirmed && !row.approvedFingerprint));
  assert.ok(reviewImport(input,updated,true).every(r=>r.existing || r.duplicate));
  console.log('PASS downloadable CSV production-parser round trip, stable IDs, leading-zero ZIPs, blank inheritance, exact finished messages, duplicate review, manual edits and paid locks across all studios.');
}

main().catch(error => {console.error(error); process.exitCode = 1;});
