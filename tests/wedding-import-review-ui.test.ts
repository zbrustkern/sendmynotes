import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {webcrypto} from 'node:crypto';
import * as contract from '../lib/wedding/import-contract';
import * as review from '../lib/wedding/recipient-review';
import * as wording from '../lib/wedding/import-wording';
import * as profiles from '../lib/wedding/profiles';
import {newWeddingHousehold} from '../lib/wedding/domain';
const nodes=(v:any):any[]=>!v || typeof v!=='object'?[]:Array.isArray(v)?v.flatMap(nodes):[v,...nodes(v.props?.children)];
const text=(v:any):string=>v==null || typeof v==='boolean'?'':typeof v!=='object'?String(v):Array.isArray(v)?v.map(text).join(''):text(v.props?.children);
const row:contract.WeddingImportRow={id:'parser-id',source:'Row 2',sourceId:'stable-id',sources:['Row 2'],envelopeName:'Jamie Fictional',firstName:'',lastName:'',insideNames:'Hi Jamie,',body:'Thank you for the scarf.',gift:'Scarf',street1:'101 Fictional Lane',street2:'',city:'Boston',state:'MA',zip:'02108',country:'',alreadyThanked:false,guestCount:1,issues:[]};
const project={templates:[],sharedBody:'Shared body.',signOff:'Love,\nTaylor'};
function harness(input=row,existing:any[]=[]) {
  const slots:any[]=[];let cursor=0, applied:any;
  const modules:any={
    react:{useState(initial:any){const i=cursor++;if(!(i in slots)) slots[i]=i===4?{importId:'fixture',sheets:[],exceptions:[],excerpts:[],counts:{sourceRows:1}}:i===7?[input]:typeof initial==='function'?initial():initial;return [slots[i],(v:any)=>slots[i]=typeof v==='function'?v(slots[i]):v];},useRef:(v:any)=>({current:v}),useEffect(){}},
    'react/jsx-runtime':{jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})},
    '@/lib/wedding/import-contract':contract,'@/lib/wedding/recipient-review':review,'@/lib/wedding/import-wording':wording,
    '@/lib/wedding/profiles':profiles,'@/lib/wedding/ai-schema':{prepareWeddingAiExcerpt:()=>''},
    './AiAction':{useAiStatus:()=>({}),AiAction:'ai-action'},
    './client':{errorMessage:(e:any)=>e.message,pluralize:(n:number,s:string)=>`${n} ${s}${n===1?'':'s'}`},
  };
  const exports:any={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('components/wedding/WeddingListImport.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:(name:string)=>{assert.ok(modules[name],name);return modules[name];},crypto:webcrypto,TextEncoder,console});
  return {render(){cursor=0;return exports.default({project,existingHouseholds:existing,onApply:async(rows:any)=>{applied=rows;}});},applied:()=>applied};
}
async function main(){
  const h=harness();let tree=h.render();
  assert.ok(text(tree).includes('Hi Jamie,\n\nThank you for the scarf.\n\nLove,\nTaylor'));
  nodes(tree).find(n=>n.type==='button'&&text(n).startsWith('Confirm and add')).props.onClick();
  for(let i=0;i<6;i++) await new Promise(r=>setTimeout(r,5));
  assert.equal(h.applied()[0].sourceId,'stable-id','review copies must not falsely appear to repeat their own stable ID');
  const reviewed=review.reviewImport([row],[],true)[0].row;
  const saved={...newWeddingHousehold('saved'),...wording.importWording(reviewed),envelopeName:row.envelopeName,gift:row.gift,sourceHouseholdId:row.sourceId,address:review.importAddress(reviewed)};
  assert.ok(!text(harness(row,[saved]).render()).includes('incoming details differ'));
  assert.ok(text(harness({...row,gift:'A different gift'},[saved]).render()).includes('incoming details differ'));
  const conflict=harness({...row,body:'Dear Nora,\n\nThank you!'});
  tree=conflict.render();assert.match(text(tree),/greetings? differ|greeting and message greeting differ/);
  nodes(tree).find(n=>n.type==='button'&&text(n).startsWith('Confirm and add')).props.onClick();
  await new Promise(r=>setImmediate(r));assert.equal(conflict.applied(),undefined);
  tree=conflict.render();assert.match(text(tree),/Choose which greeting/);
  // Select full letter in the actual control, then the displayed note and
  // submitted choice agree without adding another greeting or closing.
  nodes(tree).find(n=>n.type==='select'&&nodes(n).some(c=>c.type==='option'&&c.props.value==='letter')).props.onChange({target:{value:'letter'}});
  tree=conflict.render();assert.ok(nodes(tree).some(n=>n.type==='pre'&&text(n)==='Dear Nora,\n\nThank you!'));
  assert.ok(!nodes(tree).some(n=>n.type==='label'&&nodes(n.props.children).some(c=>c.type==='label')),'No nested labels');
  console.log('PASS import review UI: exact note preview, stable IDs, truthful change notices, conflict gate and explicit letter choice.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
