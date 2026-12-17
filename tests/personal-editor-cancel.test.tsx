import assert from "node:assert/strict";
import { createRequire } from "node:module";
import React from "react";
const require = createRequire(import.meta.url);
const originalHooks = {useState:React.useState,useRef:React.useRef,useEffect:React.useEffect};
let slots:any[] = [], cursor=0, effects:Array<()=>any>=[], cleanups:Array<()=>void>=[];
// Execute the component's event handlers with persistent hook state. No DOM or network.
React.useState = ((initial:any) => {
  const i=cursor++; if (!(i in slots)) slots[i]=typeof initial==='function'?initial():initial;
  return [slots[i],(next:any)=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];
}) as any;
React.useRef = ((initial:any) => {const i=cursor++;return slots[i] ||= {current:initial};}) as any;
React.useEffect = ((callback:()=>any)=>{effects.push(callback);}) as any;
function stub(id:string,exports:object) {const key=require.resolve(id);require.cache[key]={id:key,filename:key,loaded:true,exports} as NodeModule;}
stub('../components/v3/Step3EnvelopeAddressing',{US_STATES:[]});
stub('../lib/telemetry',{trackEventV2:async()=>{}});
const {MultiSendAddressEditor} = require('../components/v3/MultiSendAddressEditor');
const storage=new Map<string,string>();
(globalThis as any).window={sessionStorage:{getItem:(k:string)=>storage.get(k)||null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}};
const key='sendmynotes:multi-send-editor-buffer';
let guard=false, focus:unknown, undo=false, liveUnsaved=false;
let value:any;
const address={name:'Iris Park',addressLine1:'1 Main St',city:'Chicago',state:'IL',zip:'60601'};
let props:any;
function setup(count:number, mode='address') {
  slots=[]; cleanups=[]; storage.clear(); guard=false; undo=false;
  value={version:1,checkoutId:'test-checkout',note:{text:'Thinking of you.',style:'hwDavid'},recipients:Array.from({length:count},(_,i)=>({id:`r${i}`,address:{...address,name:i?'Nora Park':'Iris Park'},greeting:{mode:'inherit'}}))};
  storage.set(key,JSON.stringify(mode==='address'?{checkoutId:value.checkoutId,mode,recipientId:'new',newRecipient:true,address:{...address,name:'Typed but canceled'}}:{checkoutId:value.checkoutId,mode,recipientId:'r0',text:'Dear Unsaved,'}));
  props={value,defaultGreeting:'Dear friends,',bodyNote:'Thinking of you.',signOff:'',onChange:(next:any)=>{value=next;props.value=next;},onRemove:()=>{},unsavedGuard:(dirty:boolean,cb:unknown)=>{guard=dirty;focus=cb;},onLivePreview:(_id:string,_text:string,dirty:boolean)=>{liveUnsaved=dirty;},onUndo:()=>{
    assert.equal(guard,false,'guard cleared before parent unmount');assert.equal(focus,undefined);assert.equal(storage.has(key),false,'buffer gone before parent unmount');undo=true;
  }};
}
function render() {cursor=0;effects=[];const tree=MultiSendAddressEditor(props);for(const effect of effects){const cleanup=effect();if(cleanup)cleanups.push(cleanup);}return tree;}
function text(node:any):string {if(node==null || typeof node==='boolean')return '';if(typeof node!=='object')return String(node);if(Array.isArray(node))return node.map(text).join('');return text(node.props?.children);}
function buttons(node:any):any[] {if(!node || typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(buttons);return [...(node.type==='button'?[node]:[]),...buttons(node.props?.children)];}
for(const count of [1,2]) for(const mode of ['address','greeting']) {
  setup(count,mode);let tree=render();assert.equal(guard,true,'genuine recovered edit blocks navigation');assert(storage.has(key));
  buttons(tree).find(b=>text(b)==='Cancel').props.onClick();
  assert.equal(guard,false,'Cancel then Back/Review does not need rerender');assert.equal(focus,undefined);assert.equal(storage.has(key),false);assert.equal(liveUnsaved,false);
  assert.equal(undo,count===1 && mode==='address');
  slots=[];tree=render();assert.equal(guard,false,'re-add/remount does not resurrect canceled buffer');
}
setup(2);let tree=render();buttons(tree).find(b=>text(b)==='Cancel').props.onClick();tree=render();buttons(tree).find(b=>text(b)==='Keep one recipient').props.onClick();assert(undo);
setup(2,'greeting');render();for(const cleanup of cleanups)cleanup();assert.equal(guard,false);assert(storage.has(key),'unmount preserves genuine edits for reload');
setup(2);storage.clear();slots=[];props.defaultGreeting='Dear Sarah,';tree=render();
const keep=buttons(tree).find(b=>text(b)==='Keep “Dear Sarah,”');assert(keep);keep.props.onClick();
assert.equal(value.recipients[0].greeting.mode,'inherit','Keep does not turn inheritance into a custom override');assert.equal(value.recipients[0].greetingAcknowledgement.greeting,'Dear Sarah,');
setup(2);storage.clear();slots=[];props.bodyNote="Dear Sarah,\nMy thanks.";
let didEdit=false;
props.onEditMessage=()=>{didEdit=true;};
tree=render();
assert(text(tree).includes("two greetings"));
assert(!buttons(tree).some(b=>text(b).startsWith("Keep “")));
buttons(tree).find(b=>text(b)==="Edit shared message").props.onClick();
assert(didEdit);
assert.equal(props.bodyNote,"Dear Sarah,\nMy thanks.");
Object.assign(React,originalHooks);
console.log('personal editor Cancel, Undo, recovery and Keep regressions passed');
