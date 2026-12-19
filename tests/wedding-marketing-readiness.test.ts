import assert from "node:assert/strict";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { SINGLE_CARD_SHIPPING_TIME } from "../lib/product-facts";
import { isFirestoreMock, firestoreDb } from "../lib/firebase-admin";
import { GET, POST } from "../app/api/wedding/project/route";
import { weddingAddressReady, resolveWeddingNote, weddingWordingIssues, WEDDING_DAY, type WeddingHousehold, type WeddingProject } from "../lib/wedding/domain";
import { CHRISTMAS_PATH, entryProfile, studioProfileFromPath } from "../lib/wedding/profiles";
import { untouchedSample } from "../lib/wedding/examples";
import { getStudioPageMetadata } from "../lib/wedding/metadata";
import { isPrivateStudioEntry, measuredStudioFromPath } from "../lib/wedding/measurement";
import { safeSocialPath, socialEntry } from "../lib/stats/social-touch";
import { weddingHash } from "../lib/wedding/hash";
import { WEDDING_DEVICE_COOKIE } from "../lib/wedding/server";
import { quoteWeddingBatch } from "../lib/wedding-pricing";

const jar=new Map<string,string>();
async function call(profile:string, body?:Record<string,unknown>, status=200, scope="") {
  const request = new Request("https://studio.test/api/wedding/project", {
    method:body?"POST":"GET",headers:{origin:"https://studio.test",host:"studio.test","x-smn-studio":profile,
      ...(scope?{"x-smn-project":scope}:{}),cookie:Array.from(jar,([k,v])=>k+"="+v).join("; ")},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  const res=await (body?POST(request):GET(request));
  const data=await res.json();
  assert.equal(res.status,status,JSON.stringify({status:res.status,code:data.code,error:data.error}));
  for(const {name,value} of res.cookies.getAll()) jar.set(name,value);
  return data as {reviewSelection?:unknown[];saved?:{id:string}[];project:WeddingProject;households:WeddingHousehold[];link:string;code:string;projectCreated?:boolean};
}

async function run(){
  assert.ok(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV==="test");
  const { handlingTime, transitTime } = SINGLE_CARD_SHIPPING_TIME;
  assert.deepEqual([handlingTime.minValue, handlingTime.maxValue, transitTime.minValue, transitTime.maxValue], [1, 2, 2, 7]);
  // Both the global Product and the page-specific offer appear on an occasion page.
  for (const file of ["app/layout.tsx","app/send/[occasion]/page.tsx","app/send/[occasion]/[slug]/page.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /deliveryTime:\s*SINGLE_CARD_SHIPPING_TIME\b/, file);
    assert.doesNotMatch(source, /deliveryTime:\s*\{/, file);
  }
  const occasion="christmas-thank-you";
  assert.equal(studioProfileFromPath(CHRISTMAS_PATH),"corporate");
  assert.equal(measuredStudioFromPath(CHRISTMAS_PATH),"corporate");
  assert.equal(measuredStudioFromPath(CHRISTMAS_PATH+"/address"),"unknown");
  assert.equal(safeSocialPath(CHRISTMAS_PATH+"/other"),null);
  const url=new URL("https://sendmynotes.com"+CHRISTMAS_PATH+"?utm_source=instagram&utm_medium=organic_social&utm_campaign=christmas&utm_content=scarf");
  assert.equal(socialEntry(url,{state:"unknown"},Date.now())?.landing?.landingPath,CHRISTMAS_PATH);
  for(const param of ["code","discount","promo","token","return=payment","payment_intent_client_secret"]){
    const blocked=new URL(url.href+"&"+param);
    assert.equal(socialEntry(blocked,{state:"unknown"},Date.now()),null);
  }
  assert.ok(isPrivateStudioEntry(CHRISTMAS_PATH,new URLSearchParams("return=payment")));
  assert.ok(isPrivateStudioEntry(CHRISTMAS_PATH,new URLSearchParams(),"#wedding=private"));
  const christmas = getStudioPageMetadata("corporate", occasion);
  assert.equal(christmas.alternates?.canonical, url.origin+CHRISTMAS_PATH);
  for (const [meta, path] of [
    [christmas, "/presets/thank-you-laurel-wreath.jpg"],
    [getStudioPageMetadata("corporate"), "/presets/thinking-of-you-misty-pines.jpg"],
    [getStudioPageMetadata("kids"), "/presets/birthday-balloons.jpg"],
  ] as const) {
    const { width, height, format } = await sharp("public" + path).metadata();
    assert.equal(format, "jpeg");
    const images = meta.openGraph?.images;
    assert.ok(Array.isArray(images) && images.length === 1);
    const [image] = images;
    assert.ok(typeof image === "object" && "alt" in image && image.alt);
    assert.deepEqual(image, { url: path, width, height, type: "image/jpeg", alt: image.alt });
    assert.deepEqual(meta.twitter?.images, [path]);
  }
  assert.equal(getStudioPageMetadata("corporate").alternates?.canonical,url.origin+"/send/group");
  assert.deepEqual([5,8,10,11,12,20,25,26,50,99,100].map(n=>quoteWeddingBatch(n).subtotalCents),[4500,6600,8000,8700,9400,15000,18500,19200,36000,70300,71000]);
  const create={action:"create",new:true,sample:true};
  const list=await call("wedding",create,201);
  assert.equal(list.households.length,100);
  assert.ok(untouchedSample(list.project,list.households));
  for(const [i,row] of list.households.entries()){
    const note=resolveWeddingNote(list.project,row);
    assert.ok(note.startsWith("Dear "+row.insideName+","));
    assert.ok(note.endsWith(list.project.signOff));
    assert.deepEqual(weddingWordingIssues(list.project,row),[],row.id);
    if(!i)assert.match(note,/linen napkins/);else assert.doesNotMatch(note,/napkins/);
    if(i===1)assert.match(note,/Priya,[\s\S]*blue serving bowl/);
    if(i===6)assert.match(note,/Aunt June,[\s\S]*garden trowel/);
  }
  assert.equal(list.households[1].address.country,"GB");
  assert.ok(weddingAddressReady(list.households[2]));
  assert.equal(list.households[6].address.address1,"");
  assert.ok(!untouchedSample({...list.project,revision:2},list.households));
  assert.ok(!untouchedSample({...list.project,cover:{...list.project.cover,kind:"upload"}},list.households));
  assert.ok(!untouchedSample(list.project,[{...list.households[0],id:"real"},...list.households.slice(1)]));
  const kids=await call("kids",create,201);
  assert.notEqual(kids.households[0].bodyOverride,kids.households[1].bodyOverride);
  assert.doesNotMatch(resolveWeddingNote(kids.project,kids.households[0]),/grass on this card/);
  for(const row of kids.households) assert.deepEqual(weddingWordingIssues(kids.project,row),[]);
  const demo=await call("corporate",{...create,occasion},201);
  assert.equal(demo.project.cover.id,"preset-thankyou-laurel");
  assert.equal(demo.households.length,5);
  assert.equal(new Set(demo.households.map(r=>r.bodyOverride)).size,5);
  for(const row of demo.households) assert.deepEqual(weddingWordingIssues(demo.project,row),[]);
  const plain=await call("wedding",{...create,sample:false},201);
  assert.equal(plain.households.length,0);
  assert.equal(plain.project.sharedBody,entryProfile("wedding").defaultBody);
  const real=await call("corporate",{...create,sample:false,occasion},201);
  assert.equal(real.households.length,0);
  assert.equal(real.project.occasion,occasion);
  assert.doesNotMatch(real.project.sharedBody,/scarf|picnic/);
  const limitRef = firestoreDb.collection("weddingStartLimits").doc("active_"+weddingHash(jar.get(WEDDING_DEVICE_COOKIE)!));
  assert.equal((await limitRef.get()).exists,false, "samples and empty drafts are free");
  assert.equal((await call("kids")).project.id,kids.project.id);
  // A saved custom note qualifies when the sample is converted.
  const keep = "Thank you for the wonderful afternoon.";
  const saved = await call("kids",{action:"saveProject",revision:kids.project.revision,patch:{sharedBody:keep}});
  const transition = {action:"finishSample",projectId:kids.project.id,revision:saved.project.revision,confirmed:true};
  await call("kids",{...transition,confirmed:false},403);
  await call("kids",{...transition,revision:kids.project.revision},409);
  const converted = await call("kids",transition);
  assert.equal(converted.project.id,kids.project.id);
  assert.equal(converted.project.sharedBody,keep);
  assert.deepEqual(converted.project.cover,kids.project.cover);
  assert.equal(converted.project.householdCount,0);
  assert.equal(converted.project.sampleProject,false);
  assert.equal(converted.households.length,0);
  await call("kids",transition,409);
  const fullList=Array.from({length:250},(_,i)=>({envelopeName:"Guest "+i,insideName:"Guest "+i,street1:(i+1)+" Example Street",city:"Chicago",state:"IL",country:"US",zip:"60601"}));
  const filled=await call("kids",{action:"importHouseholds",importId:"full_after_sample",rows:fullList});
  assert.equal(filled.households.length,250);
  assert.equal(filled.project.householdCount,250);
  assert.ok(filled.households.every(row=>!row.id.startsWith("sample_")));
  assert.equal(quoteWeddingBatch(filled.households.length).subtotalCents,176000);
  const retry=await call("corporate",{action:"create"});
  assert.equal(retry.project.id,real.project.id);
  assert.equal(retry.projectCreated,undefined);
  await call("corporate",{action:"saveProject",revision:real.project.revision,patch:{occasion:"other"}},400);
  const invite=await call("corporate",{action:"invite",kind:"device"});
  assert.ok(invite.link.startsWith(CHRISTMAS_PATH+"#wedding="));
  assert.equal((await limitRef.get()).data()?.count,1, "conversion and import count once");
  const original=new Map(jar);
  jar.clear();
  const resumed=await call("corporate",{action:"redeem",token:invite.link.split("=")[1]});
  assert.equal(resumed.project.occasion,occasion);
  assert.equal(resumed.project.id,real.project.id);
  jar.clear();
  for(const [key,value] of original)jar.set(key,value);
  await limitRef.update({expiresAt:Date.now()-WEDDING_DAY});
  const group=await call("corporate",create,201);
  assert.equal(group.project.occasion,undefined);
  assert.equal(group.project.cover.id,"preset-thinking-misty-pines");
  assert.equal(group.households.length,50);
  await call("wedding",{...create,occasion},400);
  await call("corporate",{...create,occasion:"invalid"},400);
  const rows: {id:string;revision:number}[]=[]; // Sample rows cannot be selected for mailing.
  const choose={action:"rememberSelection",projectId:group.project.id,projectRevision:group.project.revision,expectedSelectionVersion:0,rows};
  await call("corporate",choose);
  assert.deepEqual((await call("corporate")).reviewSelection,rows);
  await call("corporate",{...choose,rows:[{id:"duplicate",revision:1},{id:"duplicate",revision:1}]},400);
  const fresh=await call("corporate",{action:"create",new:true,keepCurrent:true,previousProjectId:group.project.id,occasion},201);
  assert.equal(fresh.project.occasion,occasion);
  assert.equal(fresh.reviewSelection,null);
  assert.equal((await call("corporate",undefined,409,group.project.id)).code,"project_switched");
  assert.equal((await call("corporate",{action:"savedProjects"})).saved?.[0].id,group.project.id);
  const prior=await call("corporate",{action:"restoreProject",projectId:group.project.id});
  assert.equal(prior.project.id,group.project.id);
  assert.deepEqual(prior.reviewSelection,rows);
  await call("corporate",{...choose,expectedSelectionVersion:1,rows:[]});
  assert.deepEqual((await call("corporate")).reviewSelection,[]);
  const withReal=await call("corporate",{action:"importHouseholds",importId:"one_real",rows:[fullList[0]]});
  const mixed=await call("corporate",{...transition,projectId:group.project.id,revision:withReal.project.revision});
  assert.deepEqual(mixed.households,withReal.households.filter(r=>!r.id.startsWith("sample_")));
  assert.equal(mixed.project.householdCount,1);
  console.log("PASS samples, private switches, prices, Christmas routing, immutable occasion, recovery, device limit and expiry");
}
run().catch(error=>{console.error(error);process.exitCode=1;});
