import { exchangeWeddingAddress, useWeddingAddressSession, WEDDING_ADDRESS_COOKIE } from '@/lib/wedding/address';
import { WeddingError, requestStudio, assertWeddingOrigin, assertWeddingRuntime, readWeddingBody, setWeddingCookie, weddingCookie, weddingErrorResponse, weddingJson } from '@/lib/wedding/server';
export const runtime='nodejs';
const cookieName=(req:Request)=>requestStudio(req)==='wedding'?WEDDING_ADDRESS_COOKIE:`smn_${requestStudio(req)}_address`;
export async function GET(req:Request){try{assertWeddingRuntime(req);return weddingJson(await useWeddingAddressSession(weddingCookie(req,cookieName(req))));}catch(error){return weddingErrorResponse(error);}}
export async function POST(req:Request){try{assertWeddingRuntime(req);assertWeddingOrigin(req);const body=await readWeddingBody(req,20_000);
  if(body.action==='redeem'){const {token,expiresAt}=await exchangeWeddingAddress(body.token);const res=weddingJson({expiresAt,submitted:false});setWeddingCookie(res,token,cookieName(req));return res;}
  if(body.action==='submit')return weddingJson(await useWeddingAddressSession(weddingCookie(req,cookieName(req)),{address:body.address}));
  throw new WeddingError('invalid_action','Choose redeem or submit.');
}catch(error){return weddingErrorResponse(error);}}
