import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { sanitizeAttributionSnapshot } from '../../lib/attribution-classifier';
import { sanitizeAttribution } from '../../lib/telemetry-schema';
import { safeSocialPath } from '../../lib/stats/social-touch';
import * as measurement from '../../lib/wedding/measurement';
import * as profiles from '../../lib/wedding/profiles';
import * as google from '../../lib/google-ads';

const compiled = ts.transpileModule(fs.readFileSync('lib/wedding/attribution-client.ts','utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText;
export function harness(data = new Map<string,string>()) {
  let now = 0, serial = 0;
  const timers = new Map<number,{at:number; run:()=>void}>();
  const state = {consent:'granted', stored:null as any, founder:false, blocked:false, reads:0};
  const calls: {destination:string; args:any}[] = [];
  const storage = {getItem:(k:string)=>{if(state.blocked)throw Error('blocked');return data.get(k)??null;},setItem:(k:string,v:string)=>{if(state.blocked)throw Error('blocked');data.set(k,v);}};
  const win:any = {location:new URL('https://sendmynotes.com/thank-you/wedding'),sessionStorage:storage,localStorage:storage};
  const modules:Record<string,unknown> = {
    '@/components/AttributionTracker':{getStoredAttribution:()=>{state.reads++; return state.stored;}},
    '@/lib/google-ads':google,
    '@/lib/attribution-classifier':{sanitizeAttributionSnapshot}, '@/lib/telemetry-schema':{sanitizeAttribution},
    '@/lib/stats/social-touch':{safeSocialPath},
    '@/lib/journey-identity':{resolveConsentState:()=>state.consent,classifyTrafficProvenance:()=>({role:state.founder?'founder':'customer'})},
    '@/lib/meta-ads':{},
    '@/lib/telemetry':{isFounderDevice:()=>state.founder}, './measurement':measurement,'./profiles':profiles,
  };
  const exports:any = {};
  vm.runInNewContext(compiled,{exports,require:(name:string)=>{assert.ok(name in modules, 'Unmocked import');return modules[name];},
    window:win,navigator:{},process:{env:{}},URLSearchParams,
    setTimeout:(run:()=>void,delay:number)=>{const id=++serial;timers.set(id,{at:now+delay,run});return id;},
    clearTimeout:(id:number)=>timers.delete(id),
  });
  function advance(ms:number) {
    const end=now+ms;
    while(true){const next=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;
      timers.delete(next[0]);now=next[1].at;next[1].run();}
    now=end;
  }
  function attach(fail?:string) {
    win.gtag=(_type:string,name:string,args:any)=>{if(fail===name)throw Error('synthetic failure');calls.push({destination:name,args});};
    win.fbq=(_type:string,_name:string,args:any)=>{if(fail==='meta')throw Error('synthetic failure');calls.push({destination:'meta',args});};
  }
  return {state,win,calls,data,advance,attach,pending:()=>timers.size,fire:exports.fireWeddingBrowserPurchase,read:exports.readWeddingAttributionPayload};
}
