"use client";
import {useEffect, useRef, type ReactNode} from 'react';
import type {ArtworkComposition} from '@/lib/wedding/artwork-policy';
import {panCrop,pinchCrop} from '@/lib/wedding/cover-editor';

type Point={x:number;y:number};
export function CropSurface({active,crop,source,onChange,children}:{active:boolean;crop:ArtworkComposition;source:{width:number;height:number};onChange:(crop:ArtworkComposition)=>void;children:ReactNode}) {
  const points=useRef(new Map<number,Point>());
  const start=useRef<Point|null>(null);
  const intentional=useRef(false);
  const current=useRef(crop); current.current=crop;
  const clear=()=>{points.current.clear();start.current=null;intentional.current=false;};
  useEffect(()=>{clear();},[active,crop.orientation]);
  useEffect(()=>{window.addEventListener('resize',clear);return ()=>window.removeEventListener('resize',clear);},[]);
  return <div className={'wed-live-front'+(active?' wed-crop-surface':'')} style={crop.fit==="contain"?{touchAction:"auto",cursor:"auto"}:undefined} tabIndex={active?0:undefined} role={active?'group':undefined} aria-label={active && crop.fit==="contain"?"Whole image shown. Choose Fill card to adjust the crop.":active?'Crop image. Drag or pinch, or use arrow keys and the position controls.':undefined}
    onKeyDown={event=>{if(!active || crop.fit==="contain" || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();const step=event.shiftKey?20:5;onChange(panCrop(crop,source,event.currentTarget.clientWidth,event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0));}}
    onPointerDown={event=>{if(!active || crop.fit==="contain" || points.current.size>=2 || (event.pointerType==='mouse' && event.button!==0))return;event.currentTarget.setPointerCapture(event.pointerId);points.current.set(event.pointerId,{x:event.clientX,y:event.clientY});start.current={x:event.clientX,y:event.clientY};intentional.current=false;}}
    onPointerMove={event=>{
      if(!active || !points.current.has(event.pointerId))return;
      const previous=[...points.current.values()];
      const old=points.current.get(event.pointerId)!;
      const next={x:event.clientX,y:event.clientY};
      if(!intentional.current && Math.hypot(next.x-old.x,next.y-old.y)<5)return;
      intentional.current=true;
      points.current.set(event.pointerId,next);
      const rect=event.currentTarget.getBoundingClientRect();
      let result:ArtworkComposition;
      if(points.current.size===2){
        const after=[...points.current.values()];
        const distance=(p:Point[])=>Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);
        const middle=(p:Point[])=>({x:(p[0].x+p[1].x)/2-rect.left,y:(p[0].y+p[1].y)/2-rect.top});
        result=pinchCrop(current.current,source,rect.width,distance(after)/Math.max(1,distance(previous)),middle(previous),middle(after));
      }else result=panCrop(current.current,source,rect.width,next.x-old.x,next.y-old.y);
      current.current=result;onChange(result);
    }}
    onPointerUp={event=>{points.current.delete(event.pointerId);start.current=[...points.current.values()][0] || null;intentional.current=false;}}
    onPointerCancel={clear} onLostPointerCapture={event=>{points.current.delete(event.pointerId);start.current=[...points.current.values()][0] || null;intentional.current=false;}}>
    {children}
  </div>;
}
