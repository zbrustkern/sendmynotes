import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {parseWeddingFile} from '../lib/wedding/import-runner';
import {previewWeddingImport} from '../lib/wedding/import-preview';
import {reviewImport, invalidUsZip} from '../lib/wedding/recipient-review';
import {importWording, importNotePreview, incomingDetailsDiffer} from '../lib/wedding/import-wording';
import {resolveWeddingNote, weddingApprovalFingerprint, newWeddingHousehold} from '../lib/wedding/domain';
import {importPatch} from '../components/wedding/PeoplePanel';
import type {ImportFormat} from '../lib/wedding/import-contract';

async function main() {
  assert.equal(process.env.NODE_ENV,'test');
  assert.ok(process.env.SMN_TEST_DATA_DIR);
  assert.ok((await import('../lib/firebase-admin')).isFirestoreMock);
  const P=await import('../lib/wedding/project'), S=await import('../lib/wedding/server');
  const salutations=['Jamie','Hi Jamie,','Hello Jamie,','Hey Jamie,','To Jamie,','Dearest Jamie,','Dear Jamie,'];
  const cases=[...salutations.map(g=>[g,'Thank you for the scarf.']),
    ['Hi Jamie,','Hi Jamie,\n\nThank you!\n\nWarmly,\nTaylor'],
    ['Dear Jamie,','Hello Nora,\n\nThank you!\n\nLove,\nTaylor'],
    ['Hi Jamie,','Thank you!\n\nLove,\nTaylor'],
    ['Hello Jamie','Hello Jamie\n\nThank you!\n\nLove,\nTaylor'],
    ['Dear Iris & Nora,','Thank you for joining us.'],
    ['',''],
  ];
  const table=[['Row ID','Envelope Name','Greeting','Message','Gift','Street','City','State','Zip','Country'],
    ...cases.map(([g,b],i)=>['row'+i,'Jamie Fictional',g,b,'Scarf',`${100+i} Fictional Lane`,'Boston','MA',i===12?'6270':'02108',''])];
  const xlsx=execFileSync('python3',['-c',`
import sys,json,io,zipfile
from xml.sax.saxutils import escape
rows=json.load(sys.stdin); out=io.BytesIO()
with zipfile.ZipFile(out,'w') as z:
 z.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
 z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>')
 z.writestr('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="People" sheetId="1" r:id="rId1"/></sheets></workbook>')
 z.writestr('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
 z.writestr('xl/worksheets/sheet1.xml','<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+''.join('<row r="%s">'%(i+1)+''.join('<c r="%s%s" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>'%(chr(65+j),i+1,escape(v)) for j,v in enumerate(row))+'</row>' for i,row in enumerate(rows))+'</sheetData></worksheet>')
sys.stdout.buffer.write(out.getvalue())
`],{input:JSON.stringify(table)});
  for(const format of ['csv','tsv','xlsx'] as ImportFormat[]) {
    const separator=format==='tsv'?'\t':',';
    const bytes=format==='xlsx'?xlsx:Buffer.from(table.map(r=>r.map(v=>'"'+v.replaceAll('"','""')+'"').join(separator)).join('\r\n'));
    const parsed=previewWeddingImport(await parseWeddingFile(bytes,format),format);
    const reviewed=reviewImport(parsed.rows,[],true);
    assert.equal(reviewed.length,cases.length);
    const rows=reviewed.map(r=>r.row);
    assert.ok(importWording(rows[8]).conflict);
    assert.throws(()=>importPatch(rows[8],rows),/Choose which greeting/);
    rows[8]={...rows[8],messageMode:'body'};
    assert.equal(importWording(rows[8]).bodyOverride,'Thank you!\n\nLove,\nTaylor');
    const letter={...rows[8],messageMode:'letter' as const};
    assert.equal(importWording(letter).bodyOverride,cases[8][1]);
    // Blank messages inherit shared wording, preserving every explicit salutation.
    for(const salutation of salutations) {
      const patch=importPatch({...rows[0],insideNames:salutation,body:''},rows);
      assert.equal(patch.greeting,salutation==='Jamie'?undefined:salutation);
    }
    const unusual={...rows[0],body:'Thank you!\n\nForever grateful,\nTaylor',closingMode:'included' as const};
    assert.equal(importWording(unusual).signOffOverride,'');
    const noSeparateGreeting={...rows[7],insideNames:'',messageMode:'body' as const};
    assert.equal(importWording(noSeparateGreeting).greeting,'Hi Jamie,');
    const {token}=await P.createWeddingProject('wording_'+format);
    const actor=await S.requireWeddingActor(new Request('https://studio.test/api/wedding/project',{headers:{cookie:S.WEDDING_COOKIE+'='+token}}));
    await P.importWeddingHouseholds(actor,{importId:'wording_'+format,rows:rows.map(r=>importPatch(r,rows))});
    const state=await P.weddingState(actor);
    for(const [i,row] of rows.entries()) {
      const saved=state.households.find(r=>r.sourceHouseholdId===row.sourceId)!;
      const note=resolveWeddingNote(state.project,saved);
      assert.equal(note,importNotePreview(row,state.project),format+' preview → saved → proof resolver');
      assert.equal(saved.gift,'Scarf');
      assert.equal(saved.approvedFingerprint,null);
      assert.equal(incomingDetailsDiffer(row,saved),false,format+' unchanged reviewed reimport');
      if(i<7) {
        assert.ok(note.startsWith(i===0?'Dear Jamie,':salutations[i]));
        assert.ok(note.includes(state.project.signOff));
        assert.ok(!note.includes('Dear Hi'));
      }
      if(i===7 || i===10) assert.equal(note,cases[i][1]);
      if(i===8) assert.equal(note,'Dear Jamie,\n\nThank you!\n\nLove,\nTaylor');
      if(i===9) assert.equal(note,'Hi Jamie,\n\nThank you!\n\nLove,\nTaylor');
      if(i===11) assert.ok(note.startsWith('Dear Iris & Nora,'));
      if(i===12) assert.ok(invalidUsZip(saved.address));
    }
    // Approved personal edits survive repeat imports without adding rows.
    const saved=state.households[0];
    await S.weddingProjectRef(actor.projectId).collection('households').doc(saved.id).update({bodyOverride:'My edited body.',approvedFingerprint:'approved_fixture'});
    const before=(await P.weddingState(actor)).households;
    assert.equal((await P.importWeddingHouseholds(actor,{importId:'again_'+format,rows:rows.map(r=>importPatch(r,rows))})).imported,0);
    assert.deepEqual((await P.weddingState(actor)).households,before);
    assert.ok(reviewImport(parsed.rows,before,true).every(r=>r.existing));
    // Legacy draft representation remains unchanged; no implicit migration can
    // invalidate approval or change a purchased/previously reviewed note.
    for(const insideName of ['Jamie','Hi Jamie,','Hello Jamie,','Hey Jamie,','To Jamie,','Dearest Jamie,']) {
      const legacy={...newWeddingHousehold('legacy'),insideName,insideNameConfirmed:true};
      const fingerprint=weddingApprovalFingerprint(state.project,legacy);
      assert.equal(resolveWeddingNote(state.project,legacy),`Dear ${insideName},\n\n${state.project.sharedBody}\n\n${state.project.signOff}`);
      importNotePreview(rows[0],state.project);
      assert.equal(weddingApprovalFingerprint(state.project,legacy),fingerprint);
    }
  }
  console.log('PASS N02/M10: CSV, TSV, XLSX source → reviewed choice → saved note/proof resolver, conflicts, closings, gift reference, ZIP, unchanged reimport, approved edits and legacy wording.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
