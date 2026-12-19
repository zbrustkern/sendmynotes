import assert from "node:assert/strict";
import { firestoreDb, isFirestoreMock } from "../lib/firebase-admin";
import { createWeddingProject, saveWeddingProject, saveWeddingHousehold, importWeddingHouseholds, weddingState } from "../lib/wedding/project";
import { GET } from "../app/api/wedding/project/route";
import { studioCookieName } from "../lib/wedding/server";
import { weddingHash } from "../lib/wedding/hash";
import { CHRISTMAS_PATH } from "../lib/wedding/profiles";
import type { WeddingActor } from "../lib/wedding/domain";

async function main() {
  assert.ok(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV === "test");
  process.env.SOCIAL_CAPTURE_ENABLED = "true";
  const last = {utmSource:"instagram",utmMedium:"organic_social",utmCampaign:"winter_thanks",
    utmContent:"g04_reel",landingPath:CHRISTMAS_PATH,observedAt:Date.now()};
  const device = "fixture-device";
  const ref = firestoreDb.collection("weddingStartLimits").doc("active_" + weddingHash(device));
  const receipts = firestoreDb.collection("social_project_starts");
  const create = async (sample=false, founderTest=false): Promise<WeddingActor & {token:string}> => ({
    ...await createWeddingProject(device,sample,{profile:"corporate",occasion:"christmas-thank-you",founderTest,
      socialAttribution:{state:"tagged",last}}),role:"owner",verified:false,pilot:false,
  });
  const sample = await create(true);
  await saveWeddingProject(sample,{revision:1,patch:{sharedBody:"Sample edit"}});
  const projects=[];
  for (let i=0;i<6;i++) projects.push(await create());
  const [first,second,third,denied,old,blocked]=projects;
  const snapshot=await weddingState(first);
  assert.ok(!("pendingStartKey" in snapshot.project));
  const note={socialAttribution:{state:"tagged",last},revision:1,patch:{sharedBody:"My own words"}};
  await saveWeddingProject(first,note,true);
  assert.equal((await ref.get()).exists,false);
  await saveWeddingProject(first,note);
  const row={patch:{envelopeName:"Synthetic name"}};
  await saveWeddingHousehold(first,row);
  assert.equal((await ref.get()).data()?.count,1);
  await saveWeddingHousehold(second,{...row,socialAttribution:{state:"tagged",last:{...last,utmContent:"later_post"}}});
  const upload={socialAttribution:{state:"tagged",last},importId:"import_test",rows:[{envelopeName:"Fixture One"},{envelopeName:"Fixture Two"}]};
  await importWeddingHouseholds(third,upload);
  await importWeddingHouseholds(third,upload);
  await saveWeddingProject(denied,{...note,socialAttribution:{state:"unknown"}});
  await saveWeddingProject(old,{...note,socialAttribution:{state:"tagged",last:{...last,observedAt:Date.now()-31*86400000}}});
  assert.equal((await ref.get()).data()?.count,5);
  await assert.rejects(saveWeddingProject(blocked,note),{code:"project_rate_limit"});
  assert.equal((await weddingState(blocked)).project.revision,1);
  await create(true);
  await saveWeddingHousehold(first,row);
  assert.equal((await receipts.get()).size,3);
  assert.equal((await receipts.doc(second.projectId).get()).data()?.socialAttribution.last.utmContent,"later_post");
  assert.doesNotMatch(JSON.stringify((await receipts.get()).docs.map(d=>d.data())),/own words|Synthetic|Fixture|fixture-device/);
  await ref.update({expiresAt:1});
  await saveWeddingProject(blocked,note);
  await saveWeddingProject(await create(false,true),note);
  assert.equal((await receipts.get()).size,4);
  const headers = {"x-smn-studio":"corporate",cookie:studioCookieName("corporate")+"="+first.token};
  const status=async()=> (await GET(new Request("http://localhost/api/wedding/project?checkoutStatus=1",{headers}))).json();
  assert.deepEqual(await status(),{active:false,christmas:false});
  const project = firestoreDb.collection("weddingProjects").doc(first.projectId);
  await firestoreDb.collection("weddingBatches").doc("wb_fixture").set({projectId:first.projectId,actorId:first.actorId,status:"ready",expiresAt:Date.now()+60000});
  await project.update({activeBatchId:"wb_fixture",checkoutActorId:first.actorId});
  assert.deepEqual(await status(),{active:true,christmas:true});
  await project.update({checkoutActorId:"another"});
  assert.deepEqual(await status(),{active:false,christmas:false});
  console.log("PASS Muse start, rate limit, replay, privacy, checkout resume scope");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
