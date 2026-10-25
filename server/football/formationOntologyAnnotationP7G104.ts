/**
 * P7-G10.4 — additive DEVELOPMENT-only annotation sidecar.
 * Neither schema nor adapters mutate SnapMaster, Firestore, historical
 * CoachFormationReferences, P7-G8 predictions, or frozen P7-G9 annotations.
 */
import {z} from 'zod';
import {analyzeFormationObservation, lookupTerm, type SpatialResult} from './formationOntologyV1';

export const FORMATION_ANNOTATION_CONTRACT = 'VQC-P7G10.4-DEVELOPMENT-FORMATION-ANNOTATION-01' as const;
const count = z.number().int().min(0).max(5).nullable();
const side = z.object({
  receivingThreats: count,
  attachedTE: count,
  wingOrH: count,
  detached: count,
  grouping: z.enum(['BUNCH','STACK','CLUSTER','NONE','UNKNOWN']),
  spacing: z.enum(['WIDE','NORMAL','CONDENSED','NASTY','UNKNOWN']),
  evidenceFrameIndices: z.array(z.number().int().min(0).max(50)).max(51)
}).strict();

export const FormationOntologyAnnotationSchema = z.object({
  contract: z.literal(FORMATION_ANNOTATION_CONTRACT),
  partition: z.literal('DEVELOPMENT'),
  source: z.enum(['COACH_MANUAL','AI_UNVERIFIED']),
  reviewState: z.enum(['DRAFT','COACH_REVIEWED','UNVERIFIED_AI_HYPOTHESIS']),
  lineage: z.object({
    snapId: z.string().min(1).max(200),
    evidenceVersion: z.number().int().min(1),
    analysisRunId: z.string().min(1).max(200).nullable(),
    frameIndices: z.array(z.number().int().min(0).max(50)).min(1).max(51),
    sourceSha256: z.string().regex(/^[a-f0-9]{64}$/).nullable()
  }).strict(),
  atSnap: z.object({
    direction: z.enum(['BOTTOM_TO_TOP','TOP_TO_BOTTOM','LEFT_TO_RIGHT','RIGHT_TO_LEFT','UNKNOWN']),
    eligibleLeft: count,
    eligibleRight: count,
    backfieldEligibleCount: count,
    emptyBackfield: z.boolean().nullable(),
    left: side,
    right: side,
    backfield: z.enum(['UNDER_CENTER','SHOTGUN','PISTOL','I','SPLIT_BACKS','FULL_HOUSE','EMPTY','OTHER','UNKNOWN']),
    personnel: z.string().max(12).nullable()
  }).strict(),
  naming: z.object({
    structuralDescription: z.string().min(1).max(300),
    proposedPlaybookName: z.string().min(1).max(120).nullable(),
    playbookScope: z.string().min(1).max(160).nullable(),
    provenance: z.enum(['STRUCTURAL_OBSERVATION','PLAYBOOK_CANDIDATE','UNRESOLVED_TERM']),
    evidenceNote: z.string().max(600)
  }).strict()
}).strict().superRefine((item, ctx) => {
  const invalid = (path: (string | number)[], message: string) =>
    ctx.addIssue({code:'custom',path,message});
  const a=item.atSnap;
  if(item.source==='COACH_MANUAL' && item.reviewState==='UNVERIFIED_AI_HYPOTHESIS')
    invalid(['reviewState'],'A coach record cannot have an AI-hypothesis state');
  if(item.source==='AI_UNVERIFIED' && item.reviewState!=='UNVERIFIED_AI_HYPOTHESIS')
    invalid(['reviewState'],'AI predictions cannot be declared coach reviewed');
  if(a.left.receivingThreats!==a.eligibleLeft || a.right.receivingThreats!==a.eligibleRight)
    invalid(['atSnap'],'Sides and total receiving threat counts disagree');
  const known=(n:number|null):n is number=>n!==null;
  for(const [key, surface] of [['left',a.left],['right',a.right]] as const){
    const s=surface;
    if(known(s.receivingThreats)&&known(s.attachedTE)&&known(s.wingOrH)&&known(s.detached)&&
      s.attachedTE+s.wingOrH+s.detached!==s.receivingThreats)
      invalid(['atSnap',key],'TE/Wing/Detached census does not total surface count');
    if(s.grouping==='BUNCH' && known(s.receivingThreats) && s.receivingThreats<3)
      invalid(['atSnap',key,'grouping'],'Bunch must contain at least three receiving threats');
    if(s.grouping==='STACK' && known(s.receivingThreats) && s.receivingThreats<2)
      invalid(['atSnap',key,'grouping'],'Stack must contain at least two receiving threats');
    if(s.evidenceFrameIndices.some(i=>!item.lineage.frameIndices.includes(i)))
      invalid(['atSnap',key,'evidenceFrameIndices'],'Cited frame not in lineage');
    if(item.reviewState==='COACH_REVIEWED' && s.evidenceFrameIndices.length===0)
      invalid(['atSnap',key,'evidenceFrameIndices'],'Coach-reviewed surfaces require frame citations');
  }
  if(known(a.eligibleLeft)&&known(a.eligibleRight)){
    const threats=a.eligibleLeft+a.eligibleRight;
    if(threats>5) invalid(['atSnap'],'More than five offensive receiving threats');
    if(known(a.backfieldEligibleCount)&&threats+a.backfieldEligibleCount!==5)
      invalid(['atSnap','backfieldEligibleCount'],'Five eligible formation-threat accounting does not reconcile');
  }
  if(a.emptyBackfield===true && a.backfieldEligibleCount!==0)
    invalid(['atSnap','emptyBackfield'],'Empty cannot have remaining backfield eligibles');
  if(a.emptyBackfield===false && a.backfield==='EMPTY')
    invalid(['atSnap','backfield'],'EMPTY shape contradicts nonempty backfield');
  if(a.backfield==='EMPTY' && a.backfieldEligibleCount!==null && a.backfieldEligibleCount!==0)
    invalid(['atSnap','backfield'],'Empty shape contradicts backfield count');
  if(item.naming.proposedPlaybookName!==null && item.naming.provenance==='STRUCTURAL_OBSERVATION')
    invalid(['naming','provenance'],'Specific names are hypotheses, not direct structural observations');
  if(item.naming.provenance==='PLAYBOOK_CANDIDATE' &&
    (item.naming.proposedPlaybookName===null||item.naming.playbookScope===null))
    invalid(['naming'],'Scoped playbook candidate requires both term and scope');
  if(item.naming.provenance==='UNRESOLVED_TERM' && item.naming.proposedPlaybookName===null)
    invalid(['naming','proposedPlaybookName'],'Unresolved term must identify the questioned term');
  if(item.naming.playbookScope!==null && item.naming.proposedPlaybookName===null)
    invalid(['naming','playbookScope'],'Scope without candidate term');
});

export type FormationOntologyAnnotation=z.infer<typeof FormationOntologyAnnotationSchema>;
export type FormationOntologyAssessment = {
  spatial:SpatialResult;
  legacyReadOnly:{family:string;formation:string;distribution:string;tripsSide:string};
  naming:{status:'STRUCTURAL_ONLY'|'UNRESOLVED'|'SCOPED_CANDIDATE';catalogSenseIds:string[]};
};

/** Safe projection: descriptions remain separate; NEVER writes legacy SnapMaster fields. */
export function assessFormationOntologyAnnotation(item:FormationOntologyAnnotation):FormationOntologyAssessment {
  const g=item.atSnap;
  const spatial=analyzeFormationObservation({
    direction:g.direction,eligibleLeft:g.eligibleLeft,eligibleRight:g.eligibleRight,
    backfieldEligibleCount:g.backfieldEligibleCount,emptyBackfield:g.emptyBackfield
  });
  const family=spatial.family==='TRIPS'?'TRIPS':
    spatial.family==='BALANCED_2X2'?'DOUBLES / 2x2':
    spatial.family==='EMPTY'?'EMPTY':'UNKNOWN';
  const formation=spatial.family==='TRIPS'
    ? (spatial.tripsSide==='UNKNOWN'?'TRIPS':`TRIPS ${spatial.tripsSide}`)
    : family;
  const term=item.naming.proposedPlaybookName;
  const scopes=term ? lookupTerm(term,'FORMATION')
    .filter(t=>t.scope===item.naming.playbookScope && t.grade==='PROGRAM_SPECIFIC') : [];
  const status=!term?'STRUCTURAL_ONLY':
    item.naming.provenance==='PLAYBOOK_CANDIDATE'&&scopes.length>0 ? 'SCOPED_CANDIDATE':'UNRESOLVED';
  return {
    spatial,
    legacyReadOnly:{family,formation,distribution:spatial.distribution,tripsSide:spatial.tripsSide},
    naming:{status,catalogSenseIds:scopes.map(x=>x.id)}
  };
}

/** Failure is explicit; does not coerce an invalid record into a valid annotation. */
export function validateFormationOntologyAnnotation(raw:unknown):
  {valid:true;record:FormationOntologyAnnotation;assessment:FormationOntologyAssessment} |
  {valid:false;errors:string[]} {
  const checked=FormationOntologyAnnotationSchema.safeParse(raw);
  if(!checked.success)
    return {valid:false,errors:checked.error.issues.map(e=>e.path.join('.')+': '+e.message)};
  return {valid:true,record:checked.data,assessment:assessFormationOntologyAnnotation(checked.data)};
}
