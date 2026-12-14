import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { isPrivateStudioEntry } from '../lib/wedding/measurement';
import { harness as purchaseHarness } from './support/wedding-attribution-browser';
const compile=(source:string)=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const compiled=compile(fs.readFileSync('components/MarketingScripts.tsx','utf8'));
function harness(path:string) {
  const state={safeHref:null as string|null,consent:'granted',staging:false};
  const timers=new Map<number,()=>void>();let serial=0;
  const effects:Array<()=>void>=[];
  const win:any={location:new URL(path,'https://sendmynotes.com'),addEventListener:()=>{},removeEventListener:()=>{}};
  // Deliberately stale router state: emulate native history.replaceState without a router update.
  const query=new URLSearchParams(win.location.search);
  const jsx=(_type:unknown,props:any)=>props;
  const modules:Record<string,unknown>={
    'react':{useEffect:(effect:()=>void)=>effects.push(effect),useState:()=>[state.safeHref,(value:string|null)=>{state.safeHref=value;}]},
    'react/jsx-runtime':{jsx,jsxs:jsx},'next/script':{},
    'next/navigation':{usePathname:()=>win.location.pathname,useSearchParams:()=>query},
    '@/lib/google-ads':{GOOGLE_TAG_ID:'GT-SYNTHETIC',GOOGLE_ADS_ID:'AW-SYNTHETIC',GA4_MEASUREMENT_ID:'G-SYNTHETIC'},
    '@/lib/meta-ads':{META_PIXEL_ID:'SYNTHETIC'}, '@/lib/journey-identity':{resolveConsentState:()=>state.consent,SMN_CONSENT_KEY:'smn_privacy_consent'},
    '@/lib/wedding/measurement':{isPrivateStudioEntry},
  };
  const exports:any={};const env:any={};
  vm.runInNewContext(compiled,{exports,require:(name:string)=>{assert.ok(name in modules);return modules[name];},window:win,URL,URLSearchParams,
    process:{env},setTimeout:(run:()=>void)=>{const id=++serial;timers.set(id,run);return id;},clearTimeout:(id:number)=>timers.delete(id)});
  const render=()=>exports.MarketingScripts();
  const mount=()=>{const result=render();effects.shift()!();return result;};
  const tick=()=>{const pending=[...timers.values()];timers.clear();pending.forEach(run=>run());};
  return {win,state,env,render,mount,tick,pending:()=>timers.size};
}
function sourceNode(file:string,match:(node:ts.Node)=>boolean) {
  const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let found:ts.Node|undefined;
  const visit=(node:ts.Node)=>{if(match(node))found=node;else ts.forEachChild(node,visit);};visit(source);assert.ok(found);return found.getText(source);
}
const cleanup=sourceNode('components/wedding/WeddingWorkspace.tsx',node=>ts.isArrowFunction(node)&&node.getText().startsWith('() => {\n    if (location.hash)'));
const progress=sourceNode('components/wedding/ReviewPanel.tsx',node=>ts.isFunctionDeclaration(node)&&node.name?.text==='progress');
const recovery=sourceNode('components/wedding/ReviewPanel.tsx',node=>ts.isArrowFunction(node)&&node.getText().startsWith('() => {\n    let returningBatch:'));
async function main() {
  for(const path of ['/thank-you/wedding','/thank-you/kids-birthday','/send/group','/send/group/christmas-thank-you']) {
    const h=harness(path+'?return=payment&payment_intent_client_secret=synthetic-secret&payment_intent=pi_synthetic');
    assert.equal(h.mount(),null);assert.equal(h.render(),null);
    const fragment={current:null},paymentReturn={current:false},privateEntry={current:false};
    vm.runInNewContext(compile(`(${cleanup})();`),{location:h.win.location,URLSearchParams,fragment,paymentReturn,privateEntry,initialized:{current:true},history:{replaceState:(_a:unknown,_b:unknown,url:string)=>{h.win.location=new URL(url,h.win.location);}}});
    assert.equal(h.win.location.search,'');assert.equal(paymentReturn.current,true);assert.equal(privateEntry.current,true);
    h.tick();const tags=h.render();assert.equal(tags.children.length,3,'Tags mount after real address-bar cleanup despite stale router query');
    assert.equal(tags.children[0].referrerPolicy,'no-referrer');
    const tagContext:any={location:h.win.location,navigator:{},URLSearchParams,Date,localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null}};tagContext.window=tagContext;
    for(const tag of tags.children.slice(1)) {
      const code=tag.dangerouslySetInnerHTML.__html;
      assert.equal(code.includes('synthetic-secret'),false);
      const privateContext:any={location:new URL('https://sendmynotes.com'+path+'?return=payment&payment_intent_client_secret=synthetic-secret'),navigator:{},URLSearchParams};privateContext.window=privateContext;
      vm.runInNewContext(code,privateContext);assert.equal(privateContext.gtag,undefined);assert.equal(privateContext.fbq,undefined);
      const withdrawn:any={location:h.win.location,navigator:{},URLSearchParams,localStorage:{getItem:()=> 'denied'},sessionStorage:{getItem:()=>null}};
      withdrawn.window=withdrawn;
      vm.runInNewContext(code,withdrawn);assert.equal(withdrawn.gtag,undefined);assert.equal(withdrawn.fbq,undefined);
    }
    vm.runInNewContext(tags.children[1].dangerouslySetInnerHTML.__html,tagContext);
    assert.equal(typeof tagContext.gtag,'function');assert.equal(JSON.stringify(tagContext.dataLayer).includes('synthetic-secret'),false);
    for(const consent of ['denied','gpc_restricted']){h.state.consent=consent;assert.equal(h.render(),null);}h.state.consent='granted';
    h.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY='true';assert.equal(h.render(),null);
  }
  for(const path of ['/thank-you/wedding#wedding=synthetic','/thank-you/batch-receipt#receipt=synthetic','/order/synthetic?viewToken=synthetic','/comp-payment/synthetic','/send/group?code=synthetic','/send/group?discount=synthetic','/send/group?promo=synthetic']) {
    const h=harness(path);assert.equal(h.mount(),null);for(let i=0;i<130;i++)h.tick();assert.equal(h.render(),null);assert.equal(h.pending(),0,'Private polling is bounded');
  }
  // Execute the existing reconciliation effect and settled observer with isolated API/tag sinks.
  const browser=purchaseHarness();const calls:string[]=[];
  const batch={batchId:'wb_return',studioProfile:'wedding',currency:'usd',paymentMode:'live',status:'awaiting_payment',capturedCents:0,quote:{count:2}};
  let settledPromise:Promise<unknown>|undefined;
  const context:any={sessionStorage:{getItem:()=>batch.batchId},paymentReturn:true,resumedPayment:{current:false},active:batch.batchId,p:{id:'wp_synthetic'},mounted:{current:true},
    setBatch:()=>{},clearPaymentReturn:()=>{},stagingReviewOnly:false,fireWeddingBrowserPurchase:browser.fire,trackWeddingFunnelEvent:()=>{},refresh:async()=>{},notify:()=>{},weddingReceiptPaymentStatus:()=>'',isSettledStatus:(status:string)=>status==='held',
    api:async(action:string)=>{calls.push(action);return action==='status'?batch:{...batch,status:'held',capturedCents:1800};},work:(fn:()=>Promise<unknown>)=>{settledPromise=fn();}};
  vm.createContext(context);vm.runInContext(compile(progress+`\n(${recovery})();`),context);await settledPromise;
  assert.deepEqual(calls,['status','confirm']);assert.equal(browser.calls.length,0);
  browser.advance(500);browser.attach();browser.advance(500);assert.equal(browser.calls.length,3);
  await context.progress({...batch,status:'failed'});assert.equal(browser.calls.length,3,'Failed status never queues a purchase');
  await context.progress({...batch,status:'held',capturedCents:1800});assert.equal(browser.calls.length,3,'Duplicate settlement remains deduplicated');
  // Public directory links preserve each Google ID without carrying capability parameters.
  const linkSource=compile(fs.readFileSync('components/wedding/WeddingLink.tsx','utf8'));
  for(const id of ['gclid','wbraid','gbraid']) {
    const exports:any={};vm.runInNewContext(linkSource,{exports,URLSearchParams,require:(name:string)=>({
      'next/link':{},'next/navigation':{useSearchParams:()=>new URLSearchParams(`${id}=synthetic&utm_term=thanks&token=private&promo=private`)},
      '@/lib/telemetry':{},'react/jsx-runtime':{jsx:(_type:unknown,props:any)=>props},
    }[name])});
    const link=exports.WeddingLink({href:'/thank-you/wedding'});const url=new URL(link.href,'https://sendmynotes.com');
    assert.equal(url.searchParams.get(id),'synthetic');assert.equal(url.searchParams.get('utm_term'),'thanks');assert.equal(url.searchParams.has('token'),false);assert.equal(url.searchParams.has('promo'),false);
  }
  console.log('Attribution timing: real Stripe-return cleanup, safe script mount, deferred initializer guards, reconciliation and public link IDs passed.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
