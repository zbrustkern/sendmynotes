import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const compile = (path:string) => ts.transpileModule(fs.readFileSync(path,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
import {WeddingRequestError} from "../components/wedding/client";
import {requestFailed} from "../components/wedding/diagnostic";
function harness(storage=new Map<string,string>()) {
  const slots:any[]=[], effects:(()=>void)[]=[];
  let cursor=0, revision=1, initial={closing:'Warmly,\nTaylor'}, fail:Error|undefined, pending:((n:number)=>void)|undefined, delayed=false;
  const calls:any[]=[], timers=new Map<number,()=>void>(); let timer=0;
  const react={
    useRef(v:any){const i=cursor++;return slots[i]??(slots[i]={current:v});},
    useState(v:any){const i=cursor++;if(!(i in slots))slots[i]=typeof v==='function'?v():v;return [slots[i],(n:any)=>slots[i]=typeof n==='function'?n(slots[i]):n];},
    useCallback(fn:any,deps:any[]){const i=cursor++,prev=slots[i];if(!prev||deps.some((d,n)=>d!==prev.deps[n]))slots[i]={fn,deps};return slots[i].fn;},
    useEffect(fn:any,deps:any[]){const i=cursor++,prev=slots[i];if(!prev||deps.some((d,n)=>d!==prev.deps[n]))effects.push(()=>{prev?.cleanup?.();slots[i]={deps,cleanup:fn()};});},
  };
  const reports:string[]=[];
  const diagnostic={requestFailed, studioAttempt:()=>{
    let blocked=false;
    return {blocked:()=>{if(!blocked) reports.push("blocked");blocked=true;},recovered:()=>{if(blocked)reports.push("recovered");}};
  }};
  const exports:any={};
  vm.runInNewContext(compile('components/wedding/useWeddingDraft.tsx'),{exports,module:{exports},require:(name:string)=>name==='react'?react:name==='./diagnostic'?diagnostic:name==='./client'?{WeddingRequestError,errorMessage:(e:Error)=>e.message}:{jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})},sessionStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)},window:{addEventListener(){},removeEventListener(){}},document:{getElementById:()=>null},setTimeout:(fn:()=>void)=>{timers.set(++timer,fn);return timer;},clearTimeout:(id:number)=>timers.delete(id)});
  const save=(value:any,base:number)=>{calls.push({value,base});if(fail)throw fail;if(delayed)return new Promise<number>(resolve=>pending=resolve);return Promise.resolve(base+1);};
  function render(runEffects=true){cursor=0;const draft=exports.useWeddingDraft(initial,revision,save,undefined,'wording:p:row','note');if(runEffects)while(effects.length)effects.shift()!();return draft;}
  render();
  return {render,reports,calls,storage,exports,delay(){delayed=true;},resolve(n:number){delayed=false;pending!(n);},fail(e?:Error){fail=e;},server(n:number,value=initial){revision=n;initial=value;},unmount(){for(const s of slots)s?.cleanup?.();}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function main(){
  const retry=harness();
  retry.render().update({closing:"Changed"});
  for (const error of [new Error("blank"),new Error("duplicate"),new WeddingRequestError("later",429)]) {
    retry.fail(error);
    await retry.render().flush();
  }
  assert.deepEqual(retry.reports,[]);
  retry.fail(new WeddingRequestError("unavailable",503));
  await retry.render().flush();
  await retry.render().flush();
  retry.fail();
  await retry.render().flush();
  assert.deepEqual(retry.reports,["blocked","recovered"]);
  retry.render().update({closing:"New edit"});
  retry.fail(new WeddingRequestError("unavailable",503));
  await retry.render().flush();
  retry.render().useTheirs();
  assert.deepEqual(retry.reports,["blocked","recovered","blocked"]);
  for(const newline of ['\n','\r\n']){
    const h=harness(), closing='With gratitude,'+newline+'Taylor';
    h.render().update({closing});
    assert.equal(JSON.parse(h.storage.get('wording:p:row')!).value.closing,closing,'Input is buffered synchronously before debounce');
    h.unmount();
    const reload=harness(h.storage);assert.equal(reload.render().value.closing,closing);
    assert.equal(await reload.render().flush(),true);assert.equal(reload.calls[0].value.closing,closing);
    assert.equal(h.storage.size,0,'Acknowledged save clears the recovery buffer');
  }
  const h=harness();h.render().update({closing:'First'});h.delay();
  const first=h.render().flush();await tick();h.render().update({closing:'Second\nLine'});
  const approveFlush=h.render().flush();h.resolve(2);
  assert.deepEqual(await Promise.all([first,approveFlush]),[true,true]);
  assert.deepEqual(h.calls.map(c=>c.base),[1,2]);assert.equal(h.calls[1].value.closing,'Second\nLine');
  // A fast input after approval, before passive revision synchronization.
  h.server(7);h.render(false).update({closing:'Fast edit'});assert.equal(await h.render().flush(),true);assert.equal(h.calls.at(-1).base,7);
  const stale=harness();stale.render().update({closing:'Local'});stale.server(8);stale.render();stale.fail(new WeddingRequestError('Changed',409,'revision_conflict'));
  assert.equal(await stale.render().flush(),false);assert.equal(stale.calls[0].base,1,'Dirty edits never silently adopt another writer revision');
  assert.equal(stale.render().status,'conflict');
  stale.fail();stale.render().keepMine();await stale.render().flush();assert.equal(stale.calls.at(-1).base,8);
  for(const code of ['project_switched','checkout_reserved']){
    const locked=harness();locked.render().update({closing:'Keep me'});locked.fail(new WeddingRequestError('Locked',409,code));await locked.render().flush();
    const draft=locked.render();assert.equal(draft.conflictCode,code);assert.equal(draft.value.closing,'Keep me');
    const notice=JSON.stringify(locked.exports.SaveStatus({draft}));assert(!notice.includes('Save my version'));assert(!notice.includes('partner'));
    locked.fail();assert.equal(await draft.flush(),true,'Recovery retries the original revision, without bypassing server enforcement');
  }
  for(const error of [new Error('Offline'),new WeddingRequestError('Try later',429)]){
    const failed=harness();failed.render().update({closing:'Retain\nMe'});failed.fail(error);assert.equal(await failed.render().flush(),false);
    assert.equal(failed.render().status,'error');failed.fail();assert.equal(await failed.render().flush(),true,'Synchronous failures do not poison the in-flight promise');
  }
  const leaving=harness();leaving.render().update({closing:'Sending'});leaving.delay();
  const outstanding=leaving.render().flush();await tick();leaving.render().update({closing:'Keep for return'});leaving.unmount();leaving.resolve(2);await outstanding;
  assert.equal(leaving.calls.length,1,'Unmount never starts another delayed write');
  assert.equal(JSON.parse(leaving.storage.get('wording:p:row')!).value.closing,'Keep for return');
  assert.equal(JSON.parse(leaving.storage.get('wording:p:row')!).revision,2);
  const discard=harness();discard.render().update({closing:'Discard'});discard.render().useTheirs();assert.equal(discard.storage.size,0);
  console.log('PASS draft LF/CRLF reload recovery, acknowledged cleanup, delayed flush/approval serialization, fast revision adoption, dirty revision fence, lock/project recovery, offline/429 retry and discard');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
