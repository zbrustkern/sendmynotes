import { WeddingRequestError } from '../components/wedding/client';
import { studioAttempt, requestFailed } from '../components/wedding/diagnostic';
import { policyHarness } from './support/marketing-policy-browser';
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
  const env:any={};
  win.localStorage={getItem:()=>state.consent==='gpc_restricted'?'denied':state.consent};
  win.sessionStorage={getItem:()=>null};
  const {policy,nav}=policyHarness(win,env);
  const modules:Record<string,unknown>={
    'react':{useEffect:(effect:()=>void)=>effects.push(effect),useState:()=>[state.safeHref,(value:string|null)=>{state.safeHref=value;}]},
    'react/jsx-runtime':{jsx,jsxs:jsx},'next/script':{},
    'next/navigation':{usePathname:()=>win.location.pathname,useSearchParams:()=>query},
    '@/lib/google-ads':{GOOGLE_TAG_ID:'GT-SYNTHETIC',GOOGLE_ADS_ID:'AW-SYNTHETIC',GA4_MEASUREMENT_ID:'G-SYNTHETIC'},
    '@/lib/meta-ads':{META_PIXEL_ID:'SYNTHETIC'}, '@/lib/journey-identity':{resolveConsentState:()=>state.consent,SMN_CONSENT_KEY:'smn_privacy_consent'},
    '@/lib/wedding/measurement':{isPrivateStudioEntry}, '@/lib/marketing-policy':policy,
  };
  const exports:any={};
  vm.runInNewContext(compiled,{exports,require:(name:string)=>{assert.ok(name in modules);return modules[name];},window:win,URL,URLSearchParams,
    process:{env},setTimeout:(run:()=>void)=>{const id=++serial;timers.set(id,run);return id;},clearTimeout:(id:number)=>timers.delete(id)});
  const render=()=>exports.MarketingScripts();
  const mount=()=>{const result=render();effects.shift()!();return result;};
  const tick=()=>{const pending=[...timers.values()];timers.clear();pending.forEach(run=>run());};
  return {win,state,env,policy,nav,render,mount,tick,pending:()=>timers.size};
}
function sourceNode(file:string,match:(node:ts.Node)=>boolean) {
  const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let found:ts.Node|undefined;
  const visit=(node:ts.Node)=>{if(match(node))found=node;else ts.forEachChild(node,visit);};visit(source);assert.ok(found);return found.getText(source);
}
const cleanup=sourceNode('components/wedding/WeddingWorkspace.tsx',node=>ts.isArrowFunction(node)&&node.getText().startsWith('() => {\n    if (location.hash)'));
const progress=sourceNode('components/wedding/ReviewPanel.tsx',node=>ts.isFunctionDeclaration(node)&&node.name?.text==='progress');
const checkStatus=sourceNode('components/wedding/ReviewPanel.tsx',node=>ts.isFunctionDeclaration(node)&&node.name?.text==='checkPaymentStatus');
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
    const tagContext:any={window:h.win, navigator:{}, URL, URLSearchParams, Date};
    Object.defineProperty(tagContext,'gtag',{get:()=>h.win.gtag});
    for(const tag of tags.children.slice(1)) {
      const code=tag.dangerouslySetInnerHTML.__html;
      assert.equal(code.includes('synthetic-secret'),false);
      const clean=h.win.location;
      h.win.location=new URL('https://sendmynotes.com'+path+'?return=payment&payment_intent_client_secret=synthetic-secret');
      vm.runInNewContext(code,tagContext);assert.equal(h.win.gtag,undefined);assert.equal(h.win.fbq,undefined);
      h.win.location=clean;h.state.consent='denied';
      vm.runInNewContext(code,tagContext);assert.equal(h.win.gtag,undefined);assert.equal(h.win.fbq,undefined);
      h.state.consent='granted';
    }
    vm.runInNewContext(tags.children[1].dangerouslySetInnerHTML.__html,tagContext);
    assert.equal(typeof h.win.gtag,'function');assert.equal(JSON.stringify(h.win.dataLayer).includes('synthetic-secret'),false);
    for(const args of h.win.dataLayer) if(args[0]==='config') {
      assert.equal(args[2].page_location,'https://sendmynotes.com'+path);assert.equal(args[2].page_referrer,'');
    }
    const tracker=trackerHarness(h);tracker.attach();tracker.render();tracker.render();
    assert.equal(tracker.calls.length,1);assert.equal(tracker.calls[0][2].page_location,'https://sendmynotes.com'+path);assert.equal(tracker.calls[0][2].page_referrer,'');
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
  const context:any={studioAttempt,requestFailed,WeddingRequestError,verification:{current:{batchId:"",attempt:studioAttempt()}},sessionStorage:{getItem:()=>batch.batchId},paymentReturn:true,resumedPayment:{current:false},active:batch.batchId,p:{id:'wp_synthetic'},mounted:{current:true},
    setBatch:()=>{},setStatusRetry:()=>{},clearPaymentReturn:()=>{},stagingReviewOnly:false,fireWeddingBrowserPurchase:browser.fire,trackWeddingFunnelEvent:()=>{},refresh:async()=>{},notify:()=>{},weddingReceiptPaymentStatus:()=>'',isSettledStatus:(status:string)=>status==='held',
    api:async(action:string)=>{calls.push(action);return action==='status'?batch:{...batch,status:'held',capturedCents:1800};},work:(fn:()=>Promise<unknown>)=>{settledPromise=fn();}};
  vm.createContext(context);vm.runInContext(compile(progress+"\n"+checkStatus+`\n(${recovery})();`),context);await settledPromise;
  assert.deepEqual(calls,['status','confirm']);assert.equal(browser.calls.length,0);
  browser.advance(500);browser.attach();browser.advance(500);assert.equal(browser.calls.length,3);
  await context.progress({...batch,status:'failed'});assert.equal(browser.calls.length,3,'Failed status never queues a purchase');
  await context.progress({...batch,status:'held',capturedCents:1800});assert.equal(browser.calls.length,3,'Duplicate settlement remains deduplicated');
  context.sessionStorage.getItem=()=>null;
  context.resumedPayment.current=false;
  context.api=async(action:string)=>{
    calls.push(action);
    if(action==="confirm")throw new WeddingRequestError("status pending",503);
    return {...batch,status:"reconciliation",paymentCheckOnly:true};
  };
  let pending:any, retry:any;
  context.setStatusRetry=(v:any)=>{retry=v;};
  context.setBatch=(b:any)=>{pending=b;};
  vm.runInContext(compile(`(${recovery})();`),context);await settledPromise;
  assert.deepEqual(calls,['status','confirm','status','confirm']);
  assert.equal(pending,null,"Never expose a stale batch after confirmation is interrupted");
  assert.equal(retry.batchId,batch.batchId);
  assert.equal(retry.checkingReturn,true);
  assert.equal(browser.calls.length,3);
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

// Execute the real tracker component's marketing effects with hook and tag spies.
const trackerSource=sourceNode('components/AttributionTracker.tsx',node=>ts.isFunctionDeclaration(node)&&node.name?.text==='AttributionTrackerInner');
function trackerHarness(h:ReturnType<typeof harness>) {
  const refs:any[]=[];let cursor=0;const effects:Array<()=>any>=[];let cleanups:Array<()=>void>=[];
  const calls:any[]=[];let meta=0;const timers=new Map<number,()=>void>();let serial=0;
  const context:any={window:h.win,location:h.win.location,URL,URLSearchParams,GA4_MEASUREMENT_ID:'G-SYNTHETIC',isPrivateStudioEntry,
    observeMarketingEntry:h.policy.observeMarketingEntry,marketingPageContext:h.policy.marketingPageContext,
    useSearchParams:()=>new URLSearchParams(h.win.location.search),usePathname:()=>h.win.location.pathname,
    useRef:(value:any)=>refs[cursor++]??(refs[cursor-1]={current:value}),
    useEffect:(effect:()=>any)=>{if(/sendSafePageView|metaPath.current/.test(effect.toString()))effects.push(effect);},
    trackMetaPageView:()=>{meta++;},setTimeout:(run:()=>void)=>{const id=++serial;timers.set(id,run);return id;},clearTimeout:(id:number)=>timers.delete(id),
  };
  vm.createContext(context);vm.runInContext(compile(trackerSource),context);
  function render(){cleanups.forEach(fn=>fn());cleanups=[];effects.length=0;cursor=0;context.location=h.win.location;context.AttributionTrackerInner();for(const effect of effects){const cleanup=effect();if(cleanup)cleanups.push(cleanup);}}
  return {render,calls,attach:()=>{h.win.gtag=(...args:any[])=>calls.push(args);},meta:()=>meta,pending:()=>timers.size,
    tick:()=>{const runs=[...timers.values()];timers.clear();runs.forEach(run=>run());}};
}
for(const path of ['/','/thank-you/wedding','/thank-you/kids-birthday','/send/group','/send/group/christmas-thank-you']) {
  for(const id of ['gclid','wbraid','gbraid','']) {
    const query=id?`?${id}=Valid-click_1.~-&utm_source=google&utm_medium=cpc&utm_campaign=winter&utm_content=card&utm_term=thanks&unknown=synthetic-secret`:'';
    const h=harness(path+query);h.mount();const tags=h.render();
    const context:any={window:h.win,Date};Object.defineProperty(context,'gtag',{get:()=>h.win.gtag});
    vm.runInNewContext(tags.children[1].dangerouslySetInnerHTML.__html,context);
    const configs=h.win.dataLayer.filter((args:any)=>args[0]==='config');assert.equal(configs.length,3);
    assert.deepEqual(Array.from(configs,(args:any)=>args[1]),['GT-SYNTHETIC','AW-SYNTHETIC','G-SYNTHETIC']);
    for(const args of configs){const url=new URL(args[2].page_location);assert.equal(url.pathname,path);assert.equal(url.searchParams.get(id),id?'Valid-click_1.~-':null);assert.equal(args[2].send_page_view,false);assert.equal(args[2].page_referrer,'https://search.example');assert.equal(url.searchParams.has('unknown'),false);}
    const tracker=trackerHarness(h);tracker.attach();tracker.render();tracker.render();
    assert.equal(tracker.calls.length,1,'StrictMode and rerender do not duplicate entry');
    assert.equal(tracker.calls[0][2].page_location,configs[0][2].page_location);assert.equal(tracker.calls[0][2].page_referrer,configs[0][2].page_referrer);
    h.win.location=new URL('/thank-you'+query,'https://sendmynotes.com');tracker.render();tracker.render();
    assert.equal(tracker.calls.length,2);assert.equal(tracker.calls[1][2].page_location,'https://sendmynotes.com/thank-you');assert.equal(tracker.calls[1][2].page_referrer,'');assert.equal(tracker.meta(),1);
  }
}
{
  const query = "?gclid=ad-1&utm_source=google&utm_medium=cpc&utm_campaign=winter&utm_content=card&utm_term=thanks";
  const h = harness("/thank-you" + query);
  h.mount();
  const tracker = trackerHarness(h);
  tracker.attach();
  tracker.render();
  assert.deepEqual(Object.fromEntries(new URL(tracker.calls[0][2].page_location).searchParams),
    Object.fromEntries(new URLSearchParams(query)));
  for (const path of ["/thank-you/wedding", "/thank-you"]) {
    h.win.location = new URL(path + query, "https://sendmynotes.com");
    tracker.render();
    assert.equal(tracker.calls.at(-1)[2].page_location, "https://sendmynotes.com" + path);
    assert.equal(tracker.calls.at(-1)[2].page_referrer, "");
  }
  assert.equal(tracker.calls.length, 3);
}
for(const suffix of ['?gclid=first&gclid=second','?utm_source=https%3A%2F%2Fsecret.example','?utm_source=user%40example.com','?utm_source='+ 'a'.repeat(101),'?gclid='+ 'a'.repeat(256),'?gbraid=bad%20click','?utm_term=%0Asecret','#secret']) {
  const h=harness('/'+suffix);h.mount();assert.equal(h.policy.marketingPageContext().page_location,'https://sendmynotes.com/');
}
for(const referrer of ['https://sendmynotes.com/new','https://www.sendmynotes.com/new','https://staging.sendmynotes.com/new','https://checkout.stripe.com/c/pay','https://external.example/?return=payment','https://external.example/?token=secret','https://user:pass@external.example','javascript:secret','malformed']) {
  const win:any={location:new URL('https://sendmynotes.com/'),localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null}};
  assert.equal(policyHarness(win,{},referrer).policy.marketingPageContext().page_referrer,'');
}
for(const privatePath of ['/order/secret','/orders/secret','/comp-payment/secret','/email/unsubscribe','/thank-you/batch-receipt','/?viewToken=secret','/?transfer=secret','/?transferToken=secret','/?secret=secret','/?token=secret','/?discount=secret','/?code=secret','/?promo=secret','/?followupRef=secret','/?payment_intent=secret','/?payment_intent_client_secret=secret','/?redirect_status=secret','/?return=x&return=payment','/#wedding=secret']) {
  const h=harness('/?gclid=entry');h.mount();const tags=h.render();const tracker=trackerHarness(h);tracker.render();tracker.render();assert.equal(tracker.pending(),1);
  h.win.location=new URL(privatePath,'https://sendmynotes.com');
  for(const tag of tags.children.slice(1))vm.runInNewContext(tag.dangerouslySetInnerHTML.__html,{window:h.win});
  assert.equal(h.win.gtag,undefined);assert.equal(h.win.fbq,undefined);
  tracker.attach();tracker.tick();tracker.render();assert.equal(tracker.calls.length,0);assert.equal(tracker.meta(),0);assert.equal(tracker.pending(),0);
}
for(const failure of ['localStorage','sessionStorage','both','denied','staging']) {
  const h=harness('/?wbraid=entry');h.mount();const tracker=trackerHarness(h);tracker.render();
  if(failure==='both'||failure==='localStorage')Object.defineProperty(h.win,'localStorage',{get:()=>{throw Error('unavailable');}});
  if(failure==='both'||failure==='sessionStorage')h.win.sessionStorage={getItem:()=>{throw Error('unavailable');}};
  if(failure==='denied')h.win.sessionStorage={getItem:()=> 'denied'};
  if(failure==='staging')h.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY='true';
  tracker.attach();tracker.tick();tracker.render();assert.equal(tracker.calls.length,['localStorage','sessionStorage'].includes(failure)?1:0);assert.equal(tracker.pending(),0);
}
console.log('Marketing policy and actual tracker effects: campaign matrix, SPA, StrictMode, delayed privacy and real consent fallback passed.');
for(const failure of ['local','session','both','local-denied','session-denied','gpc','staging','write-only']) {
  const h=harness('/?gclid=entry');h.mount();const tags=h.render();
  const blocked={getItem:()=>{throw Error('unreadable');}};
  if(failure==='local'||failure==='both')Object.defineProperty(h.win,'localStorage',{get:()=>{throw Error('access');}});
  if(failure==='session'||failure==='both')h.win.sessionStorage=blocked;
  if(failure==='local-denied')h.win.localStorage={getItem:()=> 'denied'};
  if(failure==='session-denied')h.win.sessionStorage={getItem:()=> 'opt_out'};
  if(failure==='gpc')h.nav.globalPrivacyControl=true;
  if(failure==='staging')h.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY='true';
  if(failure==='write-only')h.win.localStorage={getItem:()=>null,setItem:()=>{throw Error('quota');}};
  const meta:any[]=[];h.win.fbq=(...args:any[])=>meta.push(args);
  const context:any={window:h.win,document:{},Date,fbq:h.win.fbq};Object.defineProperty(context,'gtag',{get:()=>h.win.gtag});
  for(const tag of tags.children.slice(1))vm.runInNewContext(tag.dangerouslySetInnerHTML.__html,context);
  const allowed=['local','session','write-only'].includes(failure);
  assert.equal(typeof h.win.gtag==='function',allowed,failure);assert.equal(meta.length,allowed?2:0,failure);
  assert.equal(Boolean(h.render()),allowed,failure);
}

main().catch(error=>{console.error(error);process.exitCode=1;});
