import { randomUUID } from 'node:crypto';
import { firestoreDb } from '../firebase-admin';
import { WEDDING_DAY, weddingApprovalFingerprint, type WeddingActor, type WeddingHousehold } from './domain';
import { assertWeddingActorInTransaction, assertWeddingMutable, weddingId, weddingProjectRef, WeddingError } from './server';
import { matchVersion, object, text } from './validation';

export async function editWeddingSelection(actor:WeddingActor, input:Record<string,unknown>) {
  const selectedWording = input.action === 'applySelectedWording';
  const undo = input.action === 'undoApproval';
  const ids = undo ? [weddingId(input.id)] : Array.isArray(input.ids) ? input.ids.map(weddingId) : [];
  if (!ids.length || ids.length > 250 || new Set(ids).size !== ids.length) throw new WeddingError('invalid_selection','Choose up to 250 different households.');
  const revisions = undo ? {[ids[0]]:input.revision} : object(input.revisions);
  return firestoreDb.runTransaction(async tx => {
    const {project} = await assertWeddingActorInTransaction(tx,actor);
    assertWeddingMutable(project);
    let templates = project.templates;
    let templateId: string | null = null;
    if (selectedWording) {
      matchVersion(project.revision,input.projectRevision);
      const body=text(input.body,16000).trim(), signOff=text(input.signOff,2000).trim();
      if (!body) throw new WeddingError('empty_wording','Write the shared note first.');
      if (body !== project.sharedBody || signOff !== project.signOff) {
        let match=templates.find(t=>t.body===body && t.signOff===signOff);
        if (!match) {
          if (templates.length>=4) throw new WeddingError('template_limit','This project has four shared templates. Choose an existing template or edit a recipient individually.');
          match={id:randomUUID(),name:'Group note '+(templates.length+1),body,signOff,revision:1};
          templates=[...templates,match];
        }
        templateId=match.id;
      }
    } else if (!undo && input.templateId !== null) {
      templateId=weddingId(input.templateId);
      if (!templates.some(t=>t.id===templateId)) throw new WeddingError('template_missing','Choose an existing template.');
    }
    const ref = weddingProjectRef(project.id);
    const rows = await Promise.all(ids.map(id=>tx.get(ref.collection('households').doc(id))));
    const paid = (project as typeof project & {paidHouseholds?:Record<string,string>}).paidHouseholds ?? {};
    rows.forEach((doc,i) => {
      const row = doc.data() as WeddingHousehold | undefined;
      if (!row || row.paidBatchId || paid[ids[i]]) throw new WeddingError('unavailable_household','Select an editable household.',409);
      matchVersion(row.revision,revisions[row.id]);
      if (selectedWording && (row.excluded || row.bodyOverride !== null || row.signOffOverride !== null))
        throw new WeddingError('personal_wording','Only include editable recipients using shared wording. Personal notes are protected.',409);
      const next = {...row,revision:row.revision+1};
      if (undo) next.approvedFingerprint=null;
      else {
        next.templateId=templateId;
        if (weddingApprovalFingerprint(project,row)!==weddingApprovalFingerprint({...project,templates},next)) {
          next.approvedFingerprint=null; next.contentRevision++;
        }
      }
      tx.set(doc.ref,next);
    });
    const at=Date.now();
    tx.update(ref,{...(selectedWording ? {templates} : {}),revision:project.revision+1,updatedAt:at,expiresAt:at+180*WEDDING_DAY});
    return {templateId};
  });
}
