import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {WeddingRequestError} from '../components/wedding/client';
import {requestFailed} from '../components/wedding/diagnostic';
import * as domain from '../lib/wedding/domain';
import * as pricing from '../lib/wedding-pricing';
import * as profiles from '../lib/wedding/profiles';
import * as receipt from '../lib/wedding/receipt-status';
const code=ts.transpileModule(fs.readFileSync('components/wedding/ReviewPanel.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText+"\nexports.TestPayForm=PayForm;";
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const nodes=(t:any):any[]=>!t||typeof t!=='object'?[]:Array.isArray(t)?t.flatMap(nodes):[t,...nodes(t.props?.children)];
const label=(t:any):string=>Array.isArray(t)?t.map(label).join(''):typeof t==='string'||typeof t==='number'?String(t):t?.props?label(t.props.children):'';
function harness(pending?: "reload" | "return") {
 const slots:any[]=[],effects:(()=>void)[]=[],listeners:Record<string,()=>void>={},timers=new Map<number,()=>void>();
 let cursor=0, timer=0, tree:any, failSave=false, delayed:((v:any)=>void)|undefined;
 let paymentCalls=0, paymentResult:any={error:{message:"Enter your card details."}};
 const calls:any[]=[], storage=new Map([['smn-review-v2:p:owner',JSON.stringify([{id:'A',revision:1}])]]);
 const project:any={id:'p',ownerId:'owner',revision:1,profile:'corporate',templates:[],sharedBody:'Thank you for your kindness.',signOff:'Love, Taylor',handwriting:'hwDavid',cover:{kind:'preset',id:'fixture',url:'/fixture.png'},returnAddress:{firstName:'Taylor',lastName:'',address1:'1 Test St',city:'Boston',state:'MA',zip:'02108',country:'US'},purchasedCount:0,expiresAt:Date.now()+86400000};
 const people=['A','B','C'].map(id=>{const r={...domain.newWeddingHousehold(id),firstName:id,envelopeName:id+' Example',insideName:id,insideNameConfirmed:true,identityConfirmed:true,addressConfirmed:true,address:project.returnAddress};r.approvedFingerprint=domain.weddingApprovalFingerprint(project,r);return r;});
 let state:any={project,households:people,actor:{actorId:'owner',projectId:'p',role:'owner'},reviewSelection:null,reviewSelectionVersion:0};
 const react={
  useRef(v:any){const i=cursor++;return slots[i]??(slots[i]={current:v});},
  useState(v:any){const i=cursor++;if(!(i in slots))slots[i]=typeof v==='function'?v():v;return [slots[i],(n:any)=>slots[i]=typeof n==='function'?n(slots[i]):n];},
  useEffect(fn:any,deps:any[]){const i=cursor++,prev=slots[i];if(!prev||!deps||deps.some((d,n)=>d!==prev.deps[n]))effects.push(()=>{prev?.cleanup?.();slots[i]={deps,cleanup:fn()};});}
 };
 const issues:string[]=[];
 const diagnostic={requestFailed,studioAttempt:()=>({blocked:(issue:string)=>issues.push(issue),recovered:()=>{}})};
 const client={WeddingRequestError,isReady:domain.weddingRowReady,noteFor:domain.resolveWeddingNote,dollars:(n:number)=>'$'+(n/100).toFixed(2),pluralize:(n:number,s:string)=>`${n} ${s}${n===1?'':'s'}`,errorMessage:(e:Error)=>e.message,
  postWedding:async(path:string,body:any)=>{calls.push({path,...body});if(body.action==='rememberSelection') {
   if(failSave)throw Error('stale');
   if(delayed)return new Promise(resolve=>{delayed=resolve;});
   return {reviewSelectionVersion:body.expectedSelectionVersion+1};
  }
  if(body.action==='cancel'){state={...state,project:{...state.project,activeBatchId:null},reviewSelectionVersion:state.reviewSelectionVersion+1,reviewSelection:[{id:'A',revision:1}]};return {batchId:body.batchId,status:'canceled'};}
  if(body.action==='quote')return {quote:{id:'quote',count:body.selection.length,lines:body.selection.map((r:any)=>({householdId:r.id,expectedRevision:r.revision})),totalCents:body.selection.length*900,bands:[],baseCents:body.selection.length*900,mailingCents:0}};
  if(body.action==='confirm' && pending){
   if(calls.filter(c=>c.action==='confirm').length===1)
    throw new WeddingRequestError("Payment has not settled in full.",409,"checkout_conflict");
   return {batchId:body.batchId,status:'held',quote:{count:1,lines:[],totalCents:900,bands:[],baseCents:900,mailingCents:0}};
  }
  if(body.action==='status')return {batchId:body.batchId,
   status:pending==='return'?'awaiting_payment':pending?'reconciliation':'ready',
   paymentCheckOnly:pending==='reload',buyerEmail:'confirmed@example.test',quote:{id:'frozen',count:1,lines:[{householdId:'A',expectedRevision:1}],totalCents:900,bands:[],baseCents:900,mailingCents:0}};
  if(['pay','reserve'].includes(body.action))throw new WeddingRequestError("Temporary failure",503);
  throw Error('Unexpected action '+body.action);
 }};
 const noop=()=>{};
 const modules:any={'./diagnostic':diagnostic,react,'react/jsx-runtime':{jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})},'./client':client,'@/lib/wedding/domain':domain,'@/lib/wedding-pricing':pricing,'@/lib/wedding/profiles':profiles,'@/lib/wedding/receipt-status':receipt,'@/context/AuthContext':{useAuth:()=>({})},'./ReturnAddress':{useReturnAddress:()=>({value:project.returnAddress,dirty:false,flush:async()=>true}),returnAddressIssue:()=>null},'./CardPanel':{handFont:()=>''},'@stripe/stripe-js':{loadStripe:noop},'@stripe/react-stripe-js':{PaymentElement:'payment-element',useStripe:()=>({confirmPayment:async()=>{paymentCalls++;await tick();return paymentResult;}}),useElements:()=>({})},'./CardFaces':{},'@/components/OrderPolicyNotice':{},'@/lib/stats/social-client':{readSocialAttribution:noop},'@/lib/wedding/attribution-client':{readWeddingAttributionPayload:noop}};
 const exports:any={};
 vm.runInNewContext(code,{exports,module:{exports},require:(name:string)=>{assert(name in modules,name);return modules[name];},console,window:{addEventListener:(n:string,fn:any)=>listeners[n]=fn,removeEventListener:noop},document:{visibilityState:'visible',addEventListener:(n:string,fn:any)=>listeners[n]=fn,removeEventListener:noop,getElementById:()=>null},location:{search:'',origin:'https://example.test',pathname:'/group'},URLSearchParams,requestAnimationFrame:(fn:any)=>fn(),sessionStorage:{removeItem:(k:string)=>storage.delete(k),getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)},setTimeout:(fn:any)=>{timers.set(++timer,fn);return timer;},clearTimeout:(id:number)=>timers.delete(id)});
 const props:any={state,paymentReturn:pending==='return',receiptEmail:{current:'wrong-project@example.test'},refresh:async()=>{await tick();render();},registerFlush:()=>noop,notify:noop,signIn:noop,mutate:noop,purchasingOpen:true};
 function render(){cursor=0;props.state=state;tree=exports.ReviewPanel(props);while(effects.length)effects.shift()!();return tree;}
 function button(text:string){const b=nodes(render()).find(n=>n.type==='button'&&label(n)===text);assert(b,text);assert(!b.props.disabled,text+' disabled');return b;}
 return {issues,calls,storage,render,button,get paymentCalls(){return paymentCalls;},paymentSuccess(){paymentResult={};},renderPay(){cursor=0;tree=exports.TestPayForm({paymentFields:noop,batch:{batchId:'b',buyerEmail:'confirmed@example.test',quote:{count:1,totalCents:900,lines:[{householdId:'A'}]}},recipients:people,projectId:'p',busy:false,stagingReviewOnly:true,confirm:async()=>calls.push({action:'confirmed'}),fail:(message:string)=>calls.push({action:'error',message})});return tree;},listeners,get tree(){return tree;},get state(){return state;},setState(s:any){state=s;render();render();},async click(text:string){button(text).props.onClick();await tick();await tick();render();render();},async timers(){for(const [id,fn]of timers){timers.delete(id);fn();}await tick();render();},delaySave(){delayed=()=>{};},resolveSave(version:number){delayed?.({reviewSelectionVersion:version});delayed=undefined;},failSave(){failSave=true;},unmount(){for(const slot of slots)slot?.cleanup?.();}};
}
async function main(){
 for (const mode of ["reload","return"] as const) {
  const pending=harness(mode);
  pending.setState({...pending.state,canResumeCheckout:false,project:{...pending.state.project,activeBatchId:"processing"}});
  await tick();await tick();pending.render();
  assert.deepEqual(pending.calls.map(c=>c.action),["status","confirm"]);
  const text=label(pending.tree);
  assert.doesNotMatch(text,/Cancel checkout|Resume payment/,mode);
  assert.ok(!nodes(pending.tree).some(n=>n.props.id==="wed-checkout"&&!n.props.disabled));
  assert.match(text,/Please don’t pay again/,mode);
  await pending.click("Check payment status");
  assert.deepEqual(pending.calls.map(c=>[c.action,c.batchId]),
   ["status","confirm","status","confirm"].map(action=>[action,"processing"]));
  assert.deepEqual(pending.issues,[],mode);
  assert.equal(pending.paymentCalls,0);
  assert.doesNotMatch(label(pending.tree),/Check payment status|Cancel checkout|Resume payment/,mode);
  assert.ok(label(pending.tree).includes(receipt.weddingReceiptPaymentStatus(false)),mode);
  console.log("PASS pending confirmation 409, safe retry to settlement without warning",mode);
 }
 const start=harness();start.render();
 await start.click("Select all 3 ready");await start.timers();
 nodes(start.tree).find(n=>n.props.id==="wed-receipt-email").props.onChange({target:{value:"qa@example.invalid"}});
 start.render();
 await start.click("Continue to secure checkout — $27.00");
 assert.deepEqual(start.issues,["checkout_open"]);
 const h=harness();h.render();
 assert.equal(nodes(h.tree).filter(n=>n.type==='input'&&n.props.type==='checkbox'&&n.props.checked).length,0,'Legacy tab storage cannot select cards');
 assert.equal(nodes(h.tree).find(n=>n.props.id==='wed-receipt-email').props.value,'','Another project receipt cannot leak');
 await h.click('Select all 3 ready');await h.timers();
 assert.equal(h.calls[0].expectedSelectionVersion,0);
 assert.equal(h.calls.find(c=>c.action==='quote').selectionVersion,1);
 h.setState({...h.state,reviewSelectionVersion:2,reviewSelection:[]});
 assert(label(h.tree).includes('Your selection needs review'));
 assert.equal(nodes(h.tree).filter(n=>n.type==='input'&&n.props.type==='checkbox'&&n.props.checked).length,0);
 await h.timers();assert.equal(h.calls.filter(c=>c.action==='quote').length,1,'Server change cannot silently quote again');
 h.setState({...h.state,reviewSelectionVersion:1,reviewSelection:[{id:'A',revision:1}]});
 assert.equal(nodes(h.tree).filter(n=>n.type==='input'&&n.props.type==='checkbox'&&n.props.checked).length,0,'Older refresh cannot win');
 h.setState({...h.state,reviewSelectionVersion:3,reviewSelection:[{id:'B',revision:1}]});
 await h.click('Confirm this selection');await h.timers();
 const last=h.calls.filter(c=>c.action==='quote').at(-1);assert.equal(last.selection[0].id,'B');assert.equal(last.selectionVersion,4);
 nodes(h.tree).find(n=>n.type==='select'&&n.props.value==='all').props.onChange({target:{value:'held'}});h.render();
 assert(label(h.tree).includes('1 selected card hidden by this filter'));
 h.listeners.focus();await tick();h.render();assert(!label(h.tree).includes('Your selection needs review'),'Returning to an unchanged list does not require reapproval');
 const d=harness();d.render();d.delaySave();d.button('Select all 3 ready').props.onClick();d.render();
 d.setState({...d.state,reviewSelectionVersion:2,reviewSelection:[]});d.resolveSave(1);await tick();d.render();
 assert.equal(nodes(d.tree).filter(n=>n.type==='input'&&n.props.type==='checkbox'&&n.props.checked).length,0,'Delayed save acknowledgement cannot restore old choices');
 d.unmount();assert.equal(d.calls.filter(c=>c.action==='rememberSelection').length,1,'Unmount never writes selection');
 const locked=harness();locked.setState({...locked.state,project:{...locked.state.project,activeBatchId:'reserved'}});await tick();locked.render();
 assert(label(locked.tree).includes('This checkout keeps your chosen cards together'));
 assert.equal(nodes(locked.tree).find(n=>n.props.id==='wed-receipt-email'),undefined);
 assert.equal(locked.storage.get('smn-receipt-v1:p:owner'),'confirmed@example.test');
 await locked.click('Resume payment');
 assert.deepEqual(locked.issues,["checkout_resume"]);
 await locked.click('Cancel checkout and keep editing');
 assert(label(locked.tree).includes('Checkout canceled. Your cards are available to edit.'));
 assert(!label(locked.tree).includes('may have changed in another tab'));
 assert.equal(locked.calls.filter(c=>c.action==='cancel').length,1);
 await locked.click('Confirm this selection');
 assert(!label(locked.tree).includes('Checkout canceled.'));
 const pay=harness();let payTree=pay.renderPay();
 assert(label(payTree).includes('Link is optional'));
 assert(label(payTree).includes('confirmed@example.test'));
 assert(label(payTree).includes('A Example'));
 const element=nodes(payTree).find(n=>n.type==='payment-element');
 assert.equal(element.props.options.defaultValues.billingDetails.name,'');
 assert(nodes(payTree).find(n=>n.type==='button').props.disabled);
 element.props.onReady();payTree=pay.renderPay();
 const submit=nodes(payTree).find(n=>n.type==='form').props.onSubmit;
 await Promise.all([submit({preventDefault(){}}),submit({preventDefault(){}})]);
 assert.equal(pay.paymentCalls,1,'Synchronous double submit is guarded');
 assert.equal(pay.calls.at(-1).message,'Enter your card details.');
 pay.paymentSuccess();payTree=pay.renderPay();await nodes(payTree).find(n=>n.type==='form').props.onSubmit({preventDefault(){}});
 assert.equal(pay.calls.at(-1).action,'confirmed','Card fallback retries without any wallet or Link enrollment');
 console.log('PASS payment blank payer name, receipt/list/total, optional Link, empty card validation, double submit and retry');
 console.log('PASS Review zero-default, tab-storage isolation, versioned quote, refresh/reorder/same-count selection, delayed response, hidden filter, lock, receipt scope and unmount');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
