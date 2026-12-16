import { NextResponse } from 'next/server';
import { firestoreDb } from '@/lib/firebase-admin';
import { WEDDING_DAY } from '@/lib/wedding/domain';
import { normalizeWeddingRecoveryEmail, sendWeddingDeviceRecoveryEmail } from '@/lib/wedding/email';
import {studioProfile, studioProfileId} from '@/lib/wedding/profiles';
import { studioCookieName, requestStudio, studioSessionCookie, WEDDING_DEVICE_COOKIE, WEDDING_PRIVATE_HEADERS, isWeddingFounderCohortRequest, assertWeddingActorInTransaction, assertWeddingOrigin, assertWeddingRuntime, newWeddingSecret, readWeddingBody, requireWeddingActor, setWeddingCookie, weddingCookie, weddingErrorResponse, weddingIdentity, weddingJson, weddingProjectRef, WeddingError } from '@/lib/wedding/server';
import { confirmSuggestions, acceptWeddingAddress, approveWeddingHouseholds, changeWeddingGrant, claimWeddingMembership, createWeddingProject, exportWeddingTracker, extendWeddingProject, importWeddingHouseholds, inviteWeddingMember, redeemWeddingInvite, revokeWeddingInvite, revokeWeddingSession, saveWeddingHousehold, saveWeddingProject, weddingState } from '@/lib/wedding/project';
import { issueWeddingPilot } from '@/lib/wedding/pilot';
import {editWeddingSelection} from '@/lib/wedding/project-commands';
import { enforceWeddingNetworkRateLimit } from '@/lib/wedding/rate-limit';
export const runtime='nodejs';
function isFounderDevice(req: Request) {
  return (req.headers.get("cookie") || "").split(";").some(part => part.trim() === "smn_founder_device=1");
}
function csvResponse(csv:string){return new NextResponse(csv,{headers:{...WEDDING_PRIVATE_HEADERS,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="thank-you-tracker.csv"'}});}
// Backups are existing revocable sessions, scoped to this route. Never return their tokens to JS.
const projectPath = '/api/wedding/project';
function backupName(req: Request, id: string) {
  return studioSessionCookie(req) + '_saved_' + id;
}
function backupIds(req: Request) {
  const prefix = backupName(req, '');
  return (req.headers.get('cookie') || '').split(';').map(pair => pair.trim().split('=')[0])
    .filter(name => name.startsWith(prefix)).map(name => name.slice(prefix.length))
    .filter(id => /^wp_[a-f0-9-]{36}$/.test(id));
}
function remember(res: NextResponse, req: Request, id: string, token: string) {
  res.cookies.set(backupName(req, id), token, {path:projectPath, maxAge:30*86400, httpOnly:true,
    sameSite:'lax', secure:process.env.NODE_ENV==='production'});
}
function withSession(req:Request,token:string){
  const headers=new Headers(req.headers),name=studioSessionCookie(req);
  headers.delete('x-smn-project');
  const existing=(headers.get('cookie')||'').split(';').map(part=>part.trim()).filter(part=>part&&!part.startsWith(name+'='));
  headers.set('cookie',[...existing,name+'='+token].join('; '));return new Request(req.url,{headers,method:'GET'});
}
export async function GET(req:Request) {
  try{const url=new URL(req.url),actor=await requireWeddingActor(req,url.searchParams.has('export')?'export':'edit');
    if(url.searchParams.has('export'))return csvResponse(await exportWeddingTracker(actor,url.searchParams.get('includeGift')==='1'));
    const limit=url.searchParams.get('limit');if(limit&&!/^\d{1,3}$/.test(limit))throw new WeddingError('invalid_page','Choose a page size between 1 and 100.');
    return weddingJson(await weddingState(actor,{cursor:url.searchParams.get('cursor')||undefined,limit:limit?Number(limit):undefined}));
  }catch(error){return weddingErrorResponse(error);}
}
export async function POST(req:Request) {
  try {
    assertWeddingRuntime(req);assertWeddingOrigin(req);const body=await readWeddingBody(req);let extra:Record<string,unknown>={};
    if (body.action === 'savedProjects' || body.action === 'restoreProject') {
      const ids = backupIds(req).slice(0,12);
      const requested = body.action === 'restoreProject' ? String(body.projectId) : '';
      const saved = [];
      for (const id of ids) {
        if(requested && requested !== id) continue;
        const token = weddingCookie(req,backupName(req,id));
        if (!token) continue;
        try {
          const actor = await requireWeddingActor(withSession(req,token));
          if (actor.projectId !== id || actor.role !== 'owner') continue;
          const project = (await weddingProjectRef(id).get()).data();
          if (!project || studioProfileId(project.profile)!==requestStudio(req)) continue;
          if (requested) {
            const res = weddingJson(await weddingState(actor));
            const old = weddingCookie(req);
            if (old && old!==token) {
              const active = await requireWeddingActor(req).catch((e:unknown) => {
                if (e instanceof WeddingError && [401,404].includes(e.status)) return null;
                throw e;
              });
              if(active?.role==='owner') remember(res,req,active.projectId,old);
            }
            setWeddingCookie(res,token,studioSessionCookie(req));
            res.cookies.set(backupName(req,id),'',{path:projectPath,maxAge:0});
            return res;
          }
          saved.push({id, occasion:project.occasion || null, count:project.householdCount, updatedAt:project.updatedAt});
        } catch(e) {
          if(requested || !(e instanceof WeddingError)) throw e;
        }
      }
      if(requested)throw new WeddingError('not_found','Reopen this project with its private link.',404);
      return weddingJson({saved});
    }
    if(body.action==='create'){
      await enforceWeddingNetworkRateLimit(req,'start');
      // Retrying the initial request with its cookie resumes the existing project.
      if(weddingCookie(req)&&body.new!==true){try{return weddingJson(await weddingState(await requireWeddingActor(req)));}catch(error){if(!(error instanceof WeddingError)||!['unauthorized','session_expired','not_found'].includes(error.code))throw error;}}
      let previous: {id:string; token:string}|null=null;
      const old=weddingCookie(req);
      if(old && body.new===true && body.keepCurrent===true) {
        const active=await requireWeddingActor(req,'owner');
        if (active.projectId!==body.previousProjectId) throw new WeddingError('project_switched','Reload to check your current project.',409);
        if (backupIds(req).length>=12) throw new WeddingError('device_full','This browser has several saved projects. Use a private return link before switching.',409);
        previous={id:active.projectId,token:old};
      }
      const device=weddingCookie(req,WEDDING_DEVICE_COOKIE)||newWeddingSecret().token;
      const created=await createWeddingProject(device,body.sample===true,{occasion:body.occasion,socialAttribution:body.socialAttribution,attribution:req.headers.get("sec-gpc")==="1"?{gpc:true}:body.attribution,founderTest:isWeddingFounderCohortRequest(req)||isFounderDevice(req),profile:requestStudio(req)}),actor=await requireWeddingActor(withSession(req,created.token));
      const response=weddingJson({...await weddingState(actor),projectCreated:true,testActivity:Boolean(actor.founderCohort||actor.pilot||isFounderDevice(req))},201);if(previous)remember(response,req,previous.id,previous.token);setWeddingCookie(response,created.token,studioSessionCookie(req));setWeddingCookie(response,device,WEDDING_DEVICE_COOKIE);return response;
    }
    if(body.action==='redeem'){
      let current;try{current=await requireWeddingActor(req);}catch(error){if(!(error instanceof WeddingError)||error.status!==401)throw error;}
      const redeemed=await redeemWeddingInvite(body.token,current),actor=await requireWeddingActor(redeemed.token?withSession(req,redeemed.token):req),state=await weddingState(actor),response=weddingJson(state);if(redeemed.token)setWeddingCookie(response,redeemed.token,studioCookieName(studioProfileId(state.project.profile)));return response;
    }
    const actor=await requireWeddingActor(req,body.action==='export'?'export':'edit');
    switch(body.action){
      case 'rememberSelection': {
        const rows = body.rows;
        if (body.projectId !== actor.projectId || !Array.isArray(rows) || rows.length>250 ||
            rows.some(row=>typeof row?.id!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.id) ||
              !Number.isSafeInteger(row.revision) || row.revision<0) ||
            new Set(rows.map(row=>row.id)).size !== rows.length)
          throw new WeddingError('invalid_selection','Review your selection again.');
        await firestoreDb.runTransaction(async tx=>{
          const {project}=await assertWeddingActorInTransaction(tx,actor);
          if (project.activeBatchId) throw new WeddingError('locked','Finish or cancel checkout first.',409);
          tx.update(weddingProjectRef(actor.projectId).collection('members').doc(actor.actorId),{
            reviewSelection:rows.map(({id,revision})=>({id,revision}))
          });
        });
        return weddingJson({saved:true});
      }
      case 'saveProject':extra=await saveWeddingProject(actor,body);break;
      case 'previewProject':return weddingJson(await saveWeddingProject(actor,body,true));
      case 'saveHousehold':extra=await saveWeddingHousehold(actor,body);break;
      case 'confirmSuggestions':extra=await confirmSuggestions(actor,body);break;
      case 'importHouseholds':extra=await importWeddingHouseholds(actor,body);break;
      case 'assignTemplate':case 'undoApproval':case 'applySelectedWording':extra=await editWeddingSelection(actor,body);break;
      case 'approve':extra=await approveWeddingHouseholds(actor,body);break;
      case 'invite':
        if(body.kind==='pilot'){if(actor.role!=='owner')throw new WeddingError('owner_required','Only the owner can invite a pilot tester.',403);extra=await issueWeddingPilot((await weddingIdentity(req,true))!,actor.projectId);}
        else extra=await inviteWeddingMember(actor,body);break;
      case 'emailDeviceLink':{
        if(actor.role!=='owner')throw new WeddingError('owner_required','Only the project owner can email a private recovery link.',403);
        if(body.confirmed!==true)throw new WeddingError('email_confirmation_required','Confirm your email address before sending your private link.',400);
        const email=normalizeWeddingRecoveryEmail(body.email);
        await enforceWeddingNetworkRateLimit(req,'recovery_email');
        const at=Date.now();
        let studioLabel=studioProfile('wedding').label;
        await firestoreDb.runTransaction(async tx=>{
          const {project}=await assertWeddingActorInTransaction(tx,actor,'owner');
          if(project.expiresAt<=at)throw new WeddingError('project_expired','Extend this project before sharing.',410);
          studioLabel=studioProfile(project.profile).label;
          const limitRef=weddingProjectRef(project.id).collection('limits').doc('recoveryEmails');
          const limit=(await tx.get(limitRef)).data();
          const fresh=!limit||Number(limit.expiresAt)<=at;
          const count=fresh?0:Number(limit.count||0);
          if(count>=5)throw new WeddingError('recovery_email_limit','You have emailed several private links today. Copy your private link below instead.',429);
          tx.set(limitRef,{count:count+1,expiresAt:fresh?at+WEDDING_DAY:Number(limit.expiresAt)});
        });
        const issued=await inviteWeddingMember(actor,{kind:'device'});
        const appOrigin=new URL(process.env.NEXT_PUBLIC_APP_URL||'https://sendmynotes.com').origin;
        const recoveryUrl=`${appOrigin}${issued.link}`;
        let emailSent=false;
        let emailWarning:string|undefined;
        try{
          const delivery=await sendWeddingDeviceRecoveryEmail({
            to:email,
            studioLabel,
            recoveryUrl,
            projectId:actor.projectId,
            inviteId:issued.inviteId,
          });
          if(delivery.sent){emailSent=true;}
          else{emailWarning=delivery.reason||'We could not send the email just now. Copy your private link below instead.';}
        }catch{
          emailWarning='We could not send the email just now. Copy your private link below instead.';
        }
        extra={...issued,emailSent,...(emailSent?{sentTo:email}:{emailWarning})};
        break;
      }
      case 'revokeInvite':await revokeWeddingInvite(actor,body.inviteId);break;
      case 'revokeSession':{const revoked=await revokeWeddingSession(actor,body.sessionId);if(revoked.revokedCurrent){const response=weddingJson(revoked);response.cookies.set(studioSessionCookie(req),'',{path:'/',maxAge:0});return response;}break;}
      case 'grant':await changeWeddingGrant(actor,body);break;
      case 'revoke':await changeWeddingGrant(actor,body,true);break;
      case 'claim':await claimWeddingMembership(actor,(await weddingIdentity(req,true))!);break;
      case 'extend':await extendWeddingProject(actor);break;
      case 'acceptAddress':extra=await acceptWeddingAddress(actor,body);break;
      case 'export':return csvResponse(await exportWeddingTracker(actor,body.includeGift===true));
      default:throw new WeddingError('invalid_action','Choose a supported project action.');
    }
    return weddingJson({...await weddingState(await requireWeddingActor(req)),...extra,testActivity:Boolean(actor.founderCohort||actor.pilot||isFounderDevice(req))});
  }catch(error){return weddingErrorResponse(error);}
}
