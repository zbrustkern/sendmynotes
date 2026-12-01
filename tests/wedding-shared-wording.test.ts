import assert from 'node:assert/strict';
import {isFirestoreMock} from '../lib/firebase-admin';
import {createWeddingProject,saveWeddingHousehold,weddingState,approveWeddingHouseholds} from '../lib/wedding/project';
import {editWeddingSelection} from '../lib/wedding/project-commands';
import {requireWeddingActor,studioCookieName,weddingProjectRef} from '../lib/wedding/server';
import {weddingResolvedFields,weddingRowReady} from '../lib/wedding/domain';
import {studioProfile, type StudioProfileId} from '../lib/wedding/profiles';

async function run(){
  assert.ok(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV==='test');
  for(const profile of ['corporate','wedding','kids'] as StudioProfileId[]){
    const {token}=await createWeddingProject('test_wording_'+profile,false,{profile});
    const actor=await requireWeddingActor(new Request('https://studio.test/api/wedding/project',{
      headers:{'x-smn-studio':profile,cookie:studioCookieName(profile)+'='+token},
    }));
    const fresh=await weddingState(actor);
    assert.equal(fresh.project.sharedBody,studioProfile(profile).defaultBody);
    assert.equal(fresh.project.signOff,studioProfile(profile).defaultSignOff);
    for(const person of ['Alex','Dana','Morgan','Taylor']){
      await saveWeddingHousehold(actor,{id:person,patch:{envelopeName:person,firstName:person,lastName:'Example',insideName:person,insideNameConfirmed:true,identityConfirmed:true,
        ...(person==='Dana'?{bodyOverride:'Thank you for the flowers.'}:{}),
        ...(person==='Taylor'?{excluded:true}:{})}});
    }
    const before=await weddingState(actor), rows=before.households;
    const revisions=Object.fromEntries(rows.map(r=>[r.id,r.revision]));
    const selection={action:'applySelectedWording',body:'I appreciated our conversation. Thank you again.',signOff:'Warmly,',projectRevision:before.project.revision,revisions};
    for(const bad of ['Dana','Taylor']){
      await assert.rejects(editWeddingSelection(actor,{...selection,ids:['Alex',bad]}),/personal notes are protected/i);
      assert.deepEqual((await weddingState(actor)).households,rows);
    }
    await assert.rejects(editWeddingSelection(actor,{...selection,ids:['Alex'],projectRevision:before.project.revision-1}),/changed on another device/i);
    const {templateId}=await editWeddingSelection(actor,{...selection,ids:['Alex']});
    const result=await weddingState(actor);
    assert(templateId);
    assert.equal(result.project.sharedBody,fresh.project.sharedBody);
    assert.equal(result.project.signOff,fresh.project.signOff);
    const messages=Object.fromEntries(result.households.map(r=>[r.id,weddingResolvedFields(result.project,r)]));
    assert.equal(messages.Alex.greeting,'Dear Alex,');
    assert.equal(messages.Alex.body,selection.body);
    assert.equal(messages.Alex.signOff,selection.signOff);
    assert.equal(messages.Dana.body,'Thank you for the flowers.');
    assert.equal(messages.Morgan.body,fresh.project.sharedBody);
    assert.equal(result.project.templates.length,1);
    const alex=result.households.find(r=>r.id==='Alex')!;
    await approveWeddingHouseholds(actor,{ids:['Alex'],mode:'shared',projectRevision:result.project.revision,revisions:{Alex:alex.revision}});
    const approved=await weddingState(actor);
    const held=approved.households.find(r=>r.id==='Alex')!;
    assert(held.approvedFingerprint);
    assert.equal(weddingRowReady(approved.project,held),false);
    await weddingProjectRef(actor.projectId).update({paidHouseholds:{Alex:'fixture_paid'}});
    await assert.rejects(editWeddingSelection(actor,{...selection,ids:['Alex'],projectRevision:approved.project.revision,revisions:{Alex:held.revision}}),/editable household/i);
  }
  console.log('PASS all studios seed useful wording, keep personal greetings and overrides, scope subgroup edits, and protect skipped, paid and stale rows. An approved note with no address stays held.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
