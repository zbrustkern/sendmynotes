import type * as opentype from 'opentype.js';
import { UploadError, UploadTreatment, UPLOAD_LIMITS } from './contracts';

export type LayoutLine = { text: string; x: number; y: number; size: number; rotate?: number };
export type TreatmentLayout = { lines: LayoutLine[]; color: string; font: string; align: 'center'; region: {x:number;y:number;width:number;height:number}; decoration: 'none'|'shadow'|'arch' };

// OpenType rounds by appending an exponent to the fractional part. For a
// coordinate just above an integer that part can already contain an exponent,
// producing NaN and truncating the glyph. These paths are fresh per render.
function pathData(path: opentype.Path): string {
  for (const command of path.commands) {
    for (const [key, value] of Object.entries(command)) {
      if (typeof value === 'number' && Math.abs(value - Math.round(value)) < 0.00001) {
        Object.assign(command, { [key]: Math.round(value) });
      }
    }
  }
  const data = path.toPathData(2);
  if (/NaN|Infinity/.test(data)) {
    throw new UploadError('invalid_lettering', 'These words could not be drawn. Try another lettering style.');
  }
  return data;
}

export function createLetteringRenderer(getTreatmentFont: (id: UploadTreatment) => opentype.Font) {
  function splitExact(text:string):string[] {
    if(typeof text!=='string')throw new UploadError('invalid_text','Enter the words you want on the front.');
    if(text.length===0)return [];
    const normalized=text;
    const lines=normalized.split('\n');
    const count=Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(normalized)).length;
    if(count>UPLOAD_LIMITS.textGraphemes||lines.length>3||(normalized.length>0&&lines.some(line=>!line.trim())))throw new UploadError('text_too_long','Use up to 40 characters on no more than three lines.');
    return lines;
  }

  function assertGlyphSupport(text:string,treatmentId:UploadTreatment):void {
    const font=getTreatmentFont(treatmentId);
    for(const char of Array.from(text)) {
      if(char==='\n'||char==='\r')continue;
      const glyph=font.charToGlyph(char);
      if(!glyph||glyph.index===0)throw new UploadError('unsupported_glyph','These words include characters this lettering style cannot render. Try different wording.');
    }
  }

  function wrapBalanced(text:string,face:opentype.Font,maxLines=3):string[] {
    const words=text.trim().split(/\s+/).filter(Boolean);
    if(words.length<=1)return [text];
    if(words.length===2)return words;
    const lineCount=Math.min(maxLines,words.length);
    let best:{score:number;lines:string[]}|undefined;
    const visit=(start:number,lines:string[])=>{
      if(lines.length===lineCount-1){
        const tail=words.slice(start).join(' ');if(!tail)return;
        const candidate=[...lines,tail];const widths=candidate.map(line=>face.getAdvanceWidth(line,1,{kerning:true}));
        const max=Math.max(...widths);const avg=widths.reduce((a,b)=>a+b,0)/widths.length;
        const score=max+widths.reduce((sum,width)=>sum+(width-avg)**2,0)/(avg||1)*0.05;
        if(!best||score<best.score)best={score,lines:candidate};
        return;
      }
      const remainingLines=lineCount-lines.length-1;
      for(let end=start+1;end<=words.length-remainingLines;end++)visit(end,[...lines,words.slice(start,end).join(' ')]);
    };
    visit(0,[]);return best?.lines||[text];
  }

  type CanvasSize = {width:number; height:number};
  function layoutTreatment(exactText:string,treatmentId:UploadTreatment,canvas:CanvasSize=UPLOAD_LIMITS):TreatmentLayout {
    let lines=splitExact(exactText);
    const region=canvas.width > canvas.height
      ? {x:112, y:105, width:canvas.width-224, height:305}
      : {x:112, y:105, width:canvas.width-224, height:390};
    if(!lines.length)return {lines:[],color:'#243b35',font:'bundled',align:'center',region,decoration:'none'};
    assertGlyphSupport(exactText,treatmentId);
    const face=getTreatmentFont(treatmentId); const font=`bundled-${treatmentId==='classic-serif'?'dm-serif-display':'fredoka'}`;
    if(treatmentId==='playful-stack'&&lines.length===1&&lines[0].trim().includes(' '))lines=wrapBalanced(lines[0],face,3);
    let size=treatmentId==='classic-serif'?164:treatmentId==='gentle-arch'?156:176;
    const maxAdvance=Math.max(...lines.map(line=>face.getAdvanceWidth(line,1,{kerning:true})));
    const lineGapFactor=treatmentId==='playful-stack'?1.05:1.12;
    size=Math.min(size,Math.floor((region.width-71)/Math.max(0.01,maxAdvance)),Math.floor(region.height/(lines.length*lineGapFactor)));
    if(size<38)throw new UploadError('text_does_not_fit','These words are too long for this treatment. Shorten the words or add line breaks.');
    const lineGap=Math.round(size*lineGapFactor); const blockHeight=lines.length*lineGap;
    if(blockHeight>region.height)throw new UploadError('text_does_not_fit','These words do not fit in the lettering area. Use fewer lines.');
    const baseline=region.y+(region.height-blockHeight)/2+size*0.82;
    const layouts=lines.map((line,i)=>({text:line,x:canvas.width/2,y:baseline+i*lineGap,size,rotate:treatmentId==='playful-stack'?(i%2===0?-2:2):0}));
    return {lines:layouts,color:treatmentId==='classic-serif'?'#243b35':treatmentId==='gentle-arch'?'#9b4939':'#e06b43',font,align:'center',region,decoration:treatmentId==='playful-stack'?'shadow':treatmentId==='gentle-arch'?'arch':'none'};
  }

  function renderLetteringSvg(layout:TreatmentLayout,canvas:CanvasSize=UPLOAD_LIMITS):string {
    // Measure the same paths we emit. Ascenders, arch lift and rotated corners
    // can escape the nominal font box. Move only the ink, never the full bleed.
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    function include(path: opentype.Path, line?: LayoutLine, shadow = false) {
      if (!path.commands.length) return;
      const box = path.getBoundingBox();
      const radians = (line?.rotate ?? 0) * Math.PI / 180;
      const cx = line?.x ?? 0, cy = line ? line.y - line.size / 2 : 0;
      for (const x of [box.x1, box.x2]) for (const y of [box.y1, box.y2]) {
        const px = cx + (x - cx) * Math.cos(radians) - (y - cy) * Math.sin(radians);
        const py = cy + (x - cx) * Math.sin(radians) + (y - cy) * Math.cos(radians);
        left = Math.min(left, px);
        right = Math.max(right, px, shadow ? x + 5 : -Infinity);
        top = Math.min(top, py);
        bottom = Math.max(bottom, py, shadow ? y + 7 : -Infinity);
      }
    }
    const nodes=layout.lines.map((line,i)=>{
      const face=getTreatmentFont(layout.font.includes('serif')?'classic-serif':'playful-stack');
      const width=face.getAdvanceWidth(line.text,line.size,{kerning:true});
      const outline = face.getPath(line.text,line.x-width/2,line.y,line.size,{kerning:true});
      const textPath = pathData(outline);
      const paths=`<path d="${textPath}"/>`;
      const shadow=layout.decoration==='shadow'?`<g transform="translate(5 7)" fill="#f8e4c6">${paths}</g>`:'';
      if(layout.decoration==='arch'&&i===0){
        // A shallow arch made from independently positioned glyph outlines keeps every glyph a real path.
        const chars=Array.from(line.text);const scale=line.size/face.unitsPerEm;const glyphs=chars.map(char=>face.charToGlyph(char));
        const kern=chars.map((_,index)=>index?face.getKerningValue(glyphs[index-1],glyphs[index])*scale:0);
        const adv=glyphs.map((glyph,index)=>(glyph.advanceWidth||0)*scale+kern[index]);const total=adv.reduce((a,b)=>a+b,0);let x=line.x-total/2;
        const arch=chars.map((_,index)=>{x+=kern[index];const glyph=glyphs[index];const gx=x+(glyph.advanceWidth||0)*scale/2;const t=(gx-line.x)/(total/2||1);const y=line.y-85*Math.max(0,1-t*t);const outline=glyph.getPath(x,y,line.size);include(outline);const path=pathData(outline);x+=(glyph.advanceWidth||0)*scale;return `<path d="${path}"/>`;}).join('');
        return `<g fill="${layout.color}">${arch}</g>`;
      }
      include(outline, line, layout.decoration === 'shadow');
      return `${shadow}<g fill="${layout.color}"${line.rotate?` transform="rotate(${line.rotate} ${line.x} ${line.y-line.size/2})"`:''}>${paths}</g>`;
    }).join('');
    const inset = 76; // quarter inch at 300 dpi plus one pixel for rounding
    const dy = Math.max(0, Math.ceil(inset - top));
    if (left < inset || right > canvas.width - inset || bottom + dy > canvas.height - inset) {
      throw new UploadError('text_does_not_fit','These words are too close to the edge. Shorten the words or add line breaks.');
    }
    const ink = dy ? `<g transform="translate(0 ${dy})">${nodes}</g>` : nodes;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}">${ink}</svg>`;
  }
  return {layoutTreatment, renderLetteringSvg, assertGlyphSupport};
}
