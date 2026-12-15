import assert from 'node:assert/strict';
import { isFirestoreMock } from '../lib/firebase-admin';
import { GET, POST } from '../app/api/wedding/project/route';
import { studioProfile, type StudioProfileId } from '../lib/wedding/profiles';
import { studioCookieName } from '../lib/wedding/server';

async function run() {
  const {studioArtworkPresets} = await import('../lib/wedding/artwork-policy');
  const {regionForCountry} = await import('../components/wedding/AddressFields');
  const {blankWeddingAddress} = await import('../lib/wedding/domain');
  const states = [{countryCode:'US',countryName:'United States',available:true,regions:[{name:'Illinois',code:'IL'}]}];
  const address = {...blankWeddingAddress(),state:'Illinois'};
  assert.equal(regionForCountry(address,'US',states),'IL');
  assert.equal(regionForCountry({...address,state:'il'},'US',states),'IL');
  assert.equal(regionForCountry(address,'US',[]),'Illinois');
  assert.equal(regionForCountry({...address,country:'US'},'CA',states),'');
  assert.equal(studioArtworkPresets('kids')[0].title,'Floral bunting');
  assert.equal(studioArtworkPresets('kids','landscape')[0].title,'Birthday balloons');
  assert.equal(studioArtworkPresets('corporate').find(item=>item.id==='preset-thankyou-laurel')?.title,'Olive & Laurel Wreath');
  assert.ok(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV === 'test');
  const jar=new Map<string,string>(), ids=new Map<StudioProfileId,string>();
  const profiles:StudioProfileId[]=['wedding','corporate','kids'];
  const request=(profile:StudioProfileId,body?:Record<string,unknown>)=>new Request('https://studio.test/api/wedding/project',{
    method:body?'POST':'GET', headers:{host:'studio.test',origin:'https://studio.test','x-smn-studio':profile,cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; ')},
    ...(body?{body:JSON.stringify(body)}:{}),
  });
  for (const profile of profiles) {
    assert.equal((await GET(request(profile))).status,401);
    const res=await POST(request(profile,{action:'create',sample:true}));assert.equal(res.status,201);
    for(const {name,value} of res.cookies.getAll()) jar.set(name,value);
    const data=await res.json();ids.set(profile,data.project.id);
    assert.equal(data.project.profile,profile);assert.equal(data.households.length,studioProfile(profile).sampleSize);
    assert.equal(data.project.handwriting,studioProfile(profile).suggestedFonts[0]);
    assert(jar.has(studioCookieName(profile)));
  }
  assert.equal(new Set(ids.values()).size,3);
  for (const profile of profiles) {
    const res=await GET(request(profile));assert.equal(res.status,200);assert.equal((await res.json()).project.id,ids.get(profile));
    const invite=await POST(request(profile,{action:'invite',kind:'device'}));assert.equal(invite.status,200);
    assert((await invite.json()).link.startsWith(studioProfile(profile).path+'#wedding='));
  }
  // Returning legacy wedding sessions still use the same cookie without an explicit studio header.
  const legacy=request('wedding');legacy.headers.delete('x-smn-studio');assert.equal((await (await GET(legacy)).json()).project.id,ids.get('wedding'));
  console.log('PASS all three studios keep distinct projects, defaults, sample lists and recovery links in one browser.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
