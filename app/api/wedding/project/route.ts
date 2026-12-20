import { reportCreationFailure } from "@/lib/wedding/diagnostic-server";
import { untouchedSample, untouchedEmptyProject } from "@/lib/wedding/examples";
import { weddingCheckoutHint } from "@/lib/wedding/resume";
import { NextResponse } from 'next/server';
import { firestoreDb } from '@/lib/firebase-admin';
import { WEDDING_DAY } from '@/lib/wedding/domain';
import { normalizeWeddingRecoveryEmail, sendWeddingDeviceRecoveryEmail } from '@/lib/wedding/email';
import {entryProfile, studioProfile, studioProfileId} from '@/lib/wedding/profiles';
import { studioCookieName, requestStudio, studioSessionCookie, WEDDING_DEVICE_COOKIE, WEDDING_PRIVATE_HEADERS, isWeddingFounderCohortRequest, assertWeddingActorInTransaction, assertWeddingOrigin, assertWeddingRuntime, newWeddingSecret, readWeddingBody, requireWeddingActor, setWeddingCookie, weddingCookie, weddingErrorResponse, weddingIdentity, weddingJson, weddingProjectRef, WeddingError } from '@/lib/wedding/server';
import { finishWeddingSample, rememberWeddingSelection, confirmSuggestions, acceptWeddingAddress, approveWeddingHouseholds, changeWeddingGrant, claimWeddingMembership, createWeddingProject, exportWeddingTracker, extendWeddingProject, importWeddingHouseholds, inviteWeddingMember, redeemWeddingInvite, revokeWeddingInvite, revokeWeddingSession, saveWeddingHousehold, saveWeddingProject, weddingState } from '@/lib/wedding/project';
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
  if(new URL(req.url).searchParams.get('checkoutStatus')==='all') {
    try {
      const studios=await Promise.all((['corporate','kids','wedding'] as const).map(async profile=>{
        const links:{label:string;path:string;backup?:boolean}[]=[];
        const headers=new Headers(req.headers);headers.set('x-smn-studio',profile);headers.delete('x-smn-project');
        const scoped=new Request(req.url,{headers});
        if(weddingCookie(scoped)) try {
          const hint=await weddingCheckoutHint(await requireWeddingActor(scoped));
          if(hint.active && studioProfileId(hint.project.profile)===profile) {const {label,path}=entryProfile(hint.project.profile,hint.project.occasion);links.push({label,path});}
        } catch(error) {if(!(error instanceof WeddingError) || ![401,403,404,410].includes(error.status)) throw error;}
        // Each cookie namespace can have twelve backups. Group and Christmas
        // share one namespace, but cannot crowd out Kids or Wedding.
        for(const id of backupIds(scoped).slice(0,12)) {
          if(links.length>=(profile==="corporate"?2:1)) break;
          const token=weddingCookie(scoped,backupName(scoped,id));
          if(!token)continue;
          try {
            const actor=await requireWeddingActor(withSession(scoped,token));
            if(actor.projectId!==id || actor.role!=='owner')continue;
            const hint=await weddingCheckoutHint(actor);
            if(hint.active && studioProfileId(hint.project.profile)===profile && !links.some(link=>link.path===entryProfile(hint.project.profile,hint.project.occasion).path)) {
              const {label,path}=entryProfile(hint.project.profile,hint.project.occasion);
              links.push({label,path,backup:true});
            }
          }catch(error){if(!(error instanceof WeddingError) || ![401,403,404,410].includes(error.status))throw error;}
        }
        return links;
      }));
      return weddingJson({links:studios.flat()});
    } catch(error) {return weddingErrorResponse(error);}
  }
  try{const url=new URL(req.url),actor=await requireWeddingActor(req,url.searchParams.has('export')?'export':'edit');
    if (url.searchParams.get("checkoutStatus") === "1") {
      const {project,active:eligible}=await weddingCheckoutHint(actor);
      const active=eligible && studioProfileId(project.profile)===requestStudio(req);
      return weddingJson({active, christmas: active && project.occasion === "christmas-thank-you"});
    }
    if(url.searchParams.has('export'))return csvResponse(await exportWeddingTracker(actor,url.searchParams.get('includeGift')==='1'));
    const limit=url.searchParams.get('limit');if(limit&&!/^\d{1,3}$/.test(limit))throw new WeddingError('invalid_page','Choose a page size between 1 and 100.');
    return weddingJson(await weddingState(actor,{cursor:url.searchParams.get('cursor')||undefined,limit:limit?Number(limit):undefined}));
  }catch(error){return weddingErrorResponse(error);}
}
export async function POST(req:Request) {
  let creating: Record<string,unknown> | undefined;
  const stale: string[]=[];
  const clean=(response:NextResponse)=>{for(const name of stale)response.cookies.set(name,'',{path:projectPath,maxAge:0});return response;};
  try {
    assertWeddingRuntime(req);assertWeddingOrigin(req);const body=await readWeddingBody(req);let extra:Record<string,unknown>={};
    if (body.action === 'savedProjects' || body.action === 'restoreProject' || body.action === 'restoreCheckout') {
      const ids = backupIds(req).slice(0,12);
      const requested = body.action === 'restoreProject' ? String(body.projectId) : '';
      const checkout = body.action === 'restoreCheckout';
      const saved = [];
      for (const id of ids) {
        if(requested && requested !== id) continue;
        const token = weddingCookie(req,backupName(req,id));
        if (!token) continue;
        try {
          const actor = await requireWeddingActor(withSession(req,token));
          if (actor.projectId !== id || actor.role !== 'owner') continue;
          const project = (await weddingProjectRef(id).get()).data();
          if (!project || project.deletedAt || studioProfileId(project.profile)!==requestStudio(req)) continue;
          if (checkout) {
            const hint = await weddingCheckoutHint(actor);
            if (!hint.active || entryProfile(hint.project.profile, hint.project.occasion).path !== body.path) continue;
          }
          if (requested || checkout) {
            const state = await weddingState(actor);
            if (checkout && !state.canResumeCheckout) continue;
            const res = weddingJson(checkout ? {restored:true} : state);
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
          if(requested || !(e instanceof WeddingError) || ![401,403,404,410].includes(e.status)) throw e;
        }
      }
      if(requested || checkout)throw new WeddingError('not_found','Reopen this project with its private link.',404);
      return weddingJson({saved});
    }
    if(body.action==='create'){
      await enforceWeddingNetworkRateLimit(req,body.sample===true?'sample':'start');
      creating=body;
      // Retrying the initial request with its cookie resumes the existing project.
      if(weddingCookie(req)&&body.new!==true){try{return weddingJson(await weddingState(await requireWeddingActor(req)));}catch(error){if(!(error instanceof WeddingError)||!['unauthorized','session_expired','not_found'].includes(error.code))throw error;}}
      if(body.new===true && body.keepCurrent!==true && body.previousProjectId && weddingCookie(req)) {
        const actor=await requireWeddingActor(req,'owner'),current=await weddingState(actor);
        if(current.project.id===body.previousProjectId && current.project.occasion===body.occasion &&
          studioProfileId(current.project.profile)===requestStudio(req) &&
          (body.sample===true ? untouchedSample(current.project,current.households) : untouchedEmptyProject(current.project,current.households)))
          return weddingJson(current);
      }
      let previous: {id:string; token:string}|null=null;
      const old=weddingCookie(req);
      if(old && body.new===true && body.keepCurrent===true) {
        const active=await requireWeddingActor(req,'owner');
        if (active.projectId!==body.previousProjectId) throw new WeddingError('project_switched','Reload to check your current project.',409);
        const retained=[];
        for(const id of backupIds(req).slice(0,12)) {
          try {
            const token=weddingCookie(req,backupName(req,id));
            if(!token) {stale.push(backupName(req,id));continue;}
            const saved=await requireWeddingActor(withSession(req,token));
            if(saved.projectId!==id) {retained.push(id);continue;}
            retained.push(id);
          } catch(error) {
            if(error instanceof WeddingError && ([401,404,410].includes(error.status)||error.code==='access_revoked')) stale.push(backupName(req,id));
            else retained.push(id);
          }
        }
        if (retained.length>=12) throw new WeddingError('device_full','This browser has 12 saved projects in this studio. Open a saved project below, or save a private return link to your current project before starting another.',409);
        previous={id:active.projectId,token:old};
      }
      const device=weddingCookie(req,WEDDING_DEVICE_COOKIE)||newWeddingSecret().token;
      const created=await createWeddingProject(device,body.sample===true,{occasion:body.occasion,socialAttribution:body.socialAttribution,attribution:req.headers.get("sec-gpc")==="1"?{gpc:true}:body.attribution,founderTest:isWeddingFounderCohortRequest(req)||isFounderDevice(req),profile:requestStudio(req)}),actor=await requireWeddingActor(withSession(req,created.token));
      const response=weddingJson({...await weddingState(actor),projectCreated:true,testActivity:Boolean(actor.founderCohort||actor.pilot||isFounderDevice(req))},201);if(previous)remember(response,req,previous.id,previous.token);setWeddingCookie(response,created.token,studioSessionCookie(req));setWeddingCookie(response,device,WEDDING_DEVICE_COOKIE);return clean(response);
    }
    if(body.action==='redeem'){
      let current;try{current=await requireWeddingActor(req);}catch(error){if(!(error instanceof WeddingError)||error.status!==401)throw error;}
      const redeemed=await redeemWeddingInvite(body.token,current),actor=await requireWeddingActor(redeemed.token?withSession(req,redeemed.token):req),state=await weddingState(actor),response=weddingJson(state);if(redeemed.token)setWeddingCookie(response,redeemed.token,studioCookieName(studioProfileId(state.project.profile)));return response;
    }
    const actor=await requireWeddingActor(req,body.action==='export'?'export':'edit');
    const startInput = { ...body, startRestricted: req.headers.get('sec-gpc')==='1',
      startTest: Boolean(actor.founderCohort || actor.pilot || isFounderDevice(req)) };
    switch(body.action){
      case 'finishSample':extra=await finishWeddingSample(actor,startInput);break;
      case 'rememberSelection': return weddingJson(await rememberWeddingSelection(actor,body));
      case 'saveProject':extra=await saveWeddingProject(actor,startInput);break;
      case 'previewProject':return weddingJson(await saveWeddingProject(actor,body,true));
      case 'saveHousehold':extra=await saveWeddingHousehold(actor,startInput);break;
      case 'confirmSuggestions':extra=await confirmSuggestions(actor,body);break;
      case 'importHouseholds':extra=await importWeddingHouseholds(actor,startInput);break;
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
  }catch(error){
    const response=clean(weddingErrorResponse(error));
    if(creating && response.status>=500) reportCreationFailure(req,creating);
    return response;
  }
}
