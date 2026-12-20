import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as domain from '../lib/wedding/domain';
import * as profiles from '../lib/wedding/profiles';
const code=ts.transpileModule(fs.readFileSync('components/wedding/client.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
async function main(){
  const exports:any={}, calls:any[]=[];
  let cookieProject='christmas';
  vm.runInNewContext(code,{exports,module:{exports},Headers,location:{pathname:'/send/group'},require:(name:string)=>{
    if(name==='@/lib/wedding/domain')return domain;
    if(name==='@/lib/wedding/profiles')return profiles;
    if(name==='@/lib/wedding/diagnostic')return {studioBrowserHeaders:()=>({"x-smn-browser":"Instagram"})};
    if(name==='@/lib/firebase-client')return {getFirebaseAuth:()=>({currentUser:null})};
    throw Error(name);
  },fetch:async(path:string,init:any)=>{
    const body=JSON.parse(init.body||'{}'), expected=init.headers.get('x-smn-project');calls.push({body,expected,browser:init.headers.get('x-smn-browser'),studio:init.headers.get('x-smn-studio')});
    if(expected && expected!==cookieProject)return {ok:false,status:409,json:async()=>({code:'project_switched',error:'Another tab switched projects.'})};
    if(body.action==='restoreProject'){assert.equal(body.projectId,'group');cookieProject='group';return {ok:true,json:async()=>({project:{id:'group'}})};}
    return {ok:true,json:async()=>({project:{id:cookieProject}})};
  }});
  exports.scopeProject('group');
  await assert.rejects(exports.postWedding('project',{action:'saveHousehold',revision:1}),{code:'project_switched',status:409});
  const restored=await exports.postWedding('project',{action:'restoreProject',projectId:'group'});
  assert.equal(restored.project.id,'group');assert.equal(calls[1].expected,null);
  await exports.postWedding('project',{action:'saveHousehold',revision:1});
  assert.equal(calls[2].expected,'group','Subsequent writes retain the project fence');
  assert.equal(calls[2].body.revision,1,'Restoration does not overwrite the draft revision');
  assert(calls.every(c=>c.studio==='corporate'));
  await exports.postWedding('checkout',{action:'restoreProject',projectId:'group'});
  assert.equal(calls[3].expected,'group','Only the authenticated project restore endpoint can omit the current-project header');
  assert(calls.every(c=>c.browser===null));
  await exports.postWedding('project',{action:'create'});
  assert.equal(calls[4].browser,'Instagram');
  assert.equal(calls[4].expected,'group');
  console.log('PASS wrong-project write rejection, original-ID restore, retained studio scope and subsequent project/revision fences (mock transport)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
