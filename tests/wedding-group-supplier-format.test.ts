import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { prepareHandwryttenCustomCard } from '../lib/handwrytten';
import { isFirestoreMock } from '../lib/firebase-admin';
import sharp from 'sharp';

async function run() {
  assert(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV === 'test');
  process.env.HANDWRYTTEN_API_KEY = 'group-format-fixture-account';
  process.env.WEDDING_STAGING_HANDWRYTTEN_TEST_DISPATCH = 'true';
  process.env.HANDWRYTTEN_TEST_MODE = 'true';
  process.env.HANDWRYTTEN_BACKPLATE_IMAGE_ID = '999';
  const plates: string[] = [];
  const cards: Array<Record<string, unknown>> = [];
  const mocked: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'api.handwrytten.com');
    if (url.pathname === '/v2/cards/uploadCustomLogo') {
      const form = init?.body as FormData;
      if (form.get('type') === 'cover') return Response.json({status:'ok',id:301});
      assert.equal(form.get('type'), 'logo');
      const file = form.get('file') as File;
      const {width,height}=await sharp(Buffer.from(await file.arrayBuffer())).metadata();
      const landscape = file.name.includes('landscape');
      assert.deepEqual([width,height], landscape ? [1650,1275] : [1275,1650]);
      plates.push(file.name);
      return Response.json({status:'ok',id:landscape ? 303 : 304});
    }
    assert.equal(url.pathname, '/v2/cards/createCustomCard');
    cards.push(JSON.parse(String(init?.body)));
    return Response.json({status:'ok',card_id:400 + cards.length});
  };
  const rawCoverBytes = {bytes:await readFile('public/aster-blanche-landscape-backplate.png')};
  const base = {orderId:'synthetic',imageUrl:'',rawCoverBytes,allowTestMode:true};
  for (const orientation of ['landscape','portrait','landscape','portrait'] as const) {
    const result = await prepareHandwryttenCustomCard({...base,orientation},mocked);
    assert(result.success);
    const last = cards.at(-1)!;
    assert.equal(last.dimension_id,orientation==='landscape'?3:4);
    assert.equal(last.back_logo_id,orientation==='landscape'?303:304);
    assert.equal(last.back_size_percent,100);
    assert.deepEqual([last.back_align,last.back_vertical_align],['center','center']);
  }
  assert.equal(plates.length,2,'Cached plates must be reused only within their format.');
  process.env.HANDWRYTTEN_API_KEY = 'other-test-account';
  assert((await prepareHandwryttenCustomCard({...base,orientation:'landscape'},mocked)).success);
  assert.equal(plates.length,3,'A second account needs its own uploaded plate.');
  process.env.HANDWRYTTEN_API_KEY = 'unavailable-test-plate';
  const failPlate: typeof fetch = async (url, init) => {
    assert.equal(new URL(String(url)).pathname,'/v2/cards/uploadCustomLogo');
    return (init?.body as FormData).get('type') === 'logo' ? Response.json({status:'error'}) : Response.json({status:'ok',id:42});
  };
  assert.equal((await prepareHandwryttenCustomCard({...base,orientation:'landscape'},failPlate)).success,false);
  console.log('Validated per-format dashboard settings, artwork sizes and scoped supplier plate reuse.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
