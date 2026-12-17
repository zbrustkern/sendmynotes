import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {cropGeometry,panCrop,pinchCrop,fitCrop,letteringIssue,readEditorDraft} from '../lib/wedding/cover-editor';
import type {ArtworkComposition} from '../lib/wedding/artwork-policy';
const crop:ArtworkComposition={orientation:'portrait',fit:'cover',zoom:1,x:0,y:0,lettering:{text:'Thank you',treatment:'classic-serif'}};

test('pan follows the finger with worker-normalized offsets and clamps boundaries',()=>{
  const source={width:3000,height:1650};
  const next=panCrop(crop,source,255,30,20);
  assert.ok(next.x<0);assert.equal(next.y,0);
  const before=cropGeometry(source,crop,255),after=cropGeometry(source,next,255);
  assert.ok(Math.abs((255-after.width)*(1+next.x)/2-(255-before.width)/2-30)<.001);
  assert.equal(panCrop(crop,source,255,10000,0).x,-1);
  assert.equal(panCrop(crop,source,255,-10000,0).x,1);
});
test('pinch anchors a source point to the moving midpoint',()=>{
  const source={width:3000,height:1650};const from={x:100,y:150},to={x:110,y:160};
  const next=pinchCrop(crop,source,255,1.5,from,to);
  const a=cropGeometry(source,crop,255),b=cropGeometry(source,next,255);
  const sourceX=(from.x-(255-a.width)/2)/a.width;
  const sourceY=(from.y-(a.frameHeight-a.height)/2)/a.height;
  assert.ok(Math.abs((255-b.width)*(1+next.x)/2+sourceX*b.width-to.x)<.001);
  assert.ok(Math.abs((b.frameHeight-b.height)*(1+next.y)/2+sourceY*b.height-to.y)<.001);
  assert.equal(pinchCrop(crop,source,255,100,from,to).zoom,3);
  assert.equal(pinchCrop(crop,source,255,.01,from,to).zoom,1);
});
test('Fit resets crop and estimates use actual output scale including panorama',()=>{
  const fit=fitCrop({...crop,zoom:3,x:1,y:-1});
  assert.deepEqual([fit.fit,fit.zoom,fit.x,fit.y],['contain',1,0,0]);
  assert.equal(cropGeometry({width:850,height:1100},crop).ppi,200);
  assert.equal(cropGeometry({width:846,height:1095},crop).ppi,199);
  assert.ok(cropGeometry({width:20000,height:1000},fit).ppi>200);
  assert.ok(cropGeometry({width:20000,height:1000},crop).ppi<200);
  assert.deepEqual(panCrop(fit,{width:3000,height:1650},255,10,0),fit);
  assert.deepEqual(pinchCrop(fit,{width:3000,height:1650},255,2,{x:10,y:5},{x:20,y:8}),fit);
});
test('exact lettering uses graphemes and preserves invalid text for editing',()=>{
  assert.equal(letteringIssue('e\u0301'.repeat(40)),'');
  assert.ok(letteringIssue('e\u0301'.repeat(41)));
  assert.equal(letteringIssue('One\nTwo\nThree'),'');assert.ok(letteringIssue('One\nTwo\nThree\nFour'));
});
test('draft validates cover identity, references and per-format crops, ignoring stored URLs',()=>{
  const source={assetId:'art_'+'a'.repeat(64),url:'https://untrusted.invalid/image'};
  const invalidText='Keep all these words '.repeat(6);
  const value={version:1,coverKey:'saved-cover',source,crop:{...crop,lettering:{...crop.lettering,text:invalidText}},formats:{portrait:{...crop,x:.4},landscape:{...crop,orientation:'landscape',zoom:2}}};
  const restored=readEditorDraft(JSON.stringify(value),'saved-cover')!;
  assert.equal(restored.source.url,`/api/wedding/artwork?id=${source.assetId}`);
  assert.equal(restored.crop.lettering.text,invalidText);
  assert.equal(restored.formats.portrait?.x,.4);assert.equal(restored.formats.landscape?.zoom,2);
  assert.equal(readEditorDraft(JSON.stringify(value),'new-cover'),null);
  assert.equal(readEditorDraft(JSON.stringify({...value,source:{assetId:'preset-unknown'}}),'saved-cover'),null);
  assert.equal(readEditorDraft(JSON.stringify({...value,crop:{...crop,zoom:4}}),'saved-cover'),null);
  assert.equal(readEditorDraft('{broken','saved-cover'),null);
});
test('editor modules parse as TSX',()=>{
  for(const file of ['components/wedding/CardPanel.tsx','components/wedding/CardFaces.tsx','components/wedding/CropSurface.tsx']){
    const result=ts.transpileModule(readFileSync(file,'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}});
    assert.deepEqual(result.diagnostics?.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);
  }
});
