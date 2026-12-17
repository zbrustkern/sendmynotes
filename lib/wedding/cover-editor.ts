import {artworkComposition, artworkDimensions, weddingArtworkPreset, type ArtworkComposition, type ArtworkOrientation} from './artwork-policy';

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export function cropGeometry(source: {width:number;height:number}, crop: ArtworkComposition, width:number = artworkDimensions(crop.orientation).width) {
  const output = artworkDimensions(crop.orientation);
  const scale = (crop.fit === 'cover' ? Math.max(output.width/source.width, output.height/source.height) * crop.zoom : Math.min(output.width/source.width, output.height/source.height));
  const displayScale = width/output.width;
  return {width:source.width*scale*displayScale, height:source.height*scale*displayScale, frameHeight:output.height*displayScale, ppi:Math.round(300/scale)};
}
export function panCrop(crop: ArtworkComposition, source: {width:number;height:number}, width:number, dx:number, dy:number): ArtworkComposition {
  if (crop.fit === 'contain') return crop;
  const next = {...crop, fit:'cover' as const};
  const geometry = cropGeometry(source,next,width);
  const offset = (position:number, delta:number, room:number) => room > .01 ? clamp(position - 2*delta/room,-1,1) : 0;
  return {...next,x:offset(next.x,dx,geometry.width-width),y:offset(next.y,dy,geometry.height-geometry.frameHeight)};
}
/** Keep the source point beneath the old midpoint beneath the new midpoint. */
export function pinchCrop(crop:ArtworkComposition, source:{width:number;height:number}, width:number, factor:number, from:{x:number;y:number}, to:{x:number;y:number}): ArtworkComposition {
  if (crop.fit === 'contain') return crop;
  const base = {...crop,fit:'cover' as const};
  const next = {...base,zoom:clamp(base.zoom*factor,1,3)};
  const before=cropGeometry(source,base,width), after=cropGeometry(source,next,width);
  const axis=(oldSize:number,newSize:number,frame:number,position:number,a:number,b:number)=> {
    const left=(frame-oldSize)*(1+position)/2;
    const nextLeft=b-(a-left)*newSize/oldSize;
    return newSize-frame>.01 ? clamp(2*nextLeft/(frame-newSize)-1,-1,1) : 0;
  };
  return {...next,x:axis(before.width,after.width,width,base.x,from.x,to.x),y:axis(before.height,after.height,after.frameHeight,base.y,from.y,to.y)};
}
export function fitCrop(crop:ArtworkComposition):ArtworkComposition {return {...crop,fit:'contain',zoom:1,x:0,y:0};}
export function letteringIssue(text:string):string {
  if (Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text)).length>40) return 'Use up to 40 characters. Your words have been kept so you can edit them.';
  if(text.split('\n').length>3) return 'Use at most three lines. Your words have been kept so you can edit them.';
  if(/[\u0000-\u0009\u000b-\u001f\u007f]/.test(text)) return 'Use plain words on at most three lines.';
  return '';
}
export type EditorSource = {assetId:string;url:string};
export type EditorDraft = {version:1; coverKey:string; source:EditorSource; crop:ArtworkComposition; formats:Partial<Record<ArtworkOrientation,ArtworkComposition>>};
export function readEditorDraft(raw:string|null,coverKey:string):EditorDraft|null {
  try {
    const value=JSON.parse(raw || 'null');
    if(value?.version!==1 || value.coverKey!==coverKey) return null;
    const id=value.source?.assetId;
    if(typeof id!=='string') return null;
    const preset=weddingArtworkPreset(id);
    if(!preset && !/^art_[a-f0-9]{64}$/.test(id)) return null;
    // URLs are resolved locally; storage never grants source authorization.
    const source={assetId:id,url:preset || `/api/wedding/artwork?id=${id}`};
    const parse=(input:ArtworkComposition)=> {
      // Invalid text remains editable across reload; never truncate the sender's words.
      if(typeof input?.lettering?.text!=='string' || input.lettering.text.length>10000) throw new Error();
      const crop=artworkComposition({...input,lettering:{...input.lettering,text:''}});
      return {...crop,lettering:{...crop.lettering,text:input.lettering.text}};
    };
    const crop=parse(value.crop), formats:EditorDraft['formats']={};
    for(const format of ['portrait','landscape'] as const) if(value.formats?.[format]) formats[format]= {...parse(value.formats[format]),orientation:format};
    return {version:1,coverKey,source,crop,formats};
  } catch {return null;}
}
