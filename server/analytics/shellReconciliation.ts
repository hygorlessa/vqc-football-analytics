import {z} from 'zod';

/**
 * Pre-snap shell (1-HIGH / 2-HIGH) reconciliation. Spec: docs/VQC_SHELL_RECONCILIATION_SPEC.md.
 * Pure and offline: nothing here calls a model or writes to Film Tagger, Firestore, QC or Game Plan.
 * Agent readings are never rewritten; a human decision is appended, never replaces the conflict.
 */
export const SHELL_RECONCILIATION_VERSION='VQC-SHELL-RECONCILIATION-01' as const;
/** Operating convention, not a universal football rule: a high-safety candidate is >= this many yards behind the LOS. */
export const HIGH_SAFETY_MIN_DEPTH_YARDS=10;
export const MAX_LOOKBACK_SECONDS=0.5;

export const ShellLabelSchema=z.enum(['1-HIGH','2-HIGH','UNKNOWN']);
export type ShellLabel=z.infer<typeof ShellLabelSchema>;

const nonEmpty=z.string().trim().min(1);
const seconds=z.number().finite().min(0);

export const AgentShellReadingSchema=z.strictObject({
  source:z.enum(['FILM_TAGGER','TACTICAL_ANALYST']),
  label:ShellLabelSchema,
  evidence:nonEmpty,
  analysisRunId:nonEmpty,
  evidenceVersion:z.number().int().min(1),
  phase:z.literal('PRE_SNAP')
});

/** No spatial-mark fields exist on purpose: clicks on frames cannot resolve the conflict by themselves. */
export const HumanShellDecisionSchema=z.strictObject({
  label:ShellLabelSchema,
  reviewer:nonEmpty,
  frameSeconds:seconds,
  justification:nonEmpty,
  decidedAt:z.iso.datetime(),
  phase:z.literal('PRE_SNAP'),
  /** False when the LOS, depth or visibility do not allow counting safeties: the label must then be UNKNOWN. */
  evidenceSufficient:z.boolean()
});

export const ShellReconciliationRecordSchema=z.strictObject({
  schema_version:z.literal(SHELL_RECONCILIATION_VERSION),
  clipId:nonEmpty,
  snapId:nonEmpty,
  analysisRunId:nonEmpty,
  evidenceVersion:z.number().int().min(1),
  phase:z.literal('PRE_SNAP'),
  /** lastFrameSeconds = last frame before the ball moves; lookback only clarifies what is visible in that frame. */
  observation_window:z.strictObject({lastFrameSeconds:seconds,lookbackSeconds:z.number().finite().min(0).max(MAX_LOOKBACK_SECONDS)}),
  definitionsVersion:nonEmpty,
  readings:z.array(AgentShellReadingSchema).length(2),
  humanDecisions:z.array(HumanShellDecisionSchema)
}).superRefine((r,ctx)=>{
  const bad=(message:string,path:(string|number)[])=>ctx.addIssue({code:'custom',message,path});
  if(new Set(r.readings.map(x=>x.source)).size!==2) bad('readings must be one FILM_TAGGER and one TACTICAL_ANALYST',['readings']);
  r.readings.forEach((x,i)=>{
    if(x.analysisRunId!==r.analysisRunId||x.evidenceVersion!==r.evidenceVersion) bad('reading from another execution',['readings',i]);
  });
  const lo=r.observation_window.lastFrameSeconds-r.observation_window.lookbackSeconds;
  let prev='';
  r.humanDecisions.forEach((d,i)=>{
    if(d.frameSeconds<lo-1e-9||d.frameSeconds>r.observation_window.lastFrameSeconds+1e-9) bad('decision frame outside the observation window',['humanDecisions',i,'frameSeconds']);
    if(d.label!=='UNKNOWN'&&!d.evidenceSufficient) bad('a definitive label needs sufficient evidence',['humanDecisions',i,'label']);
    if(Date.parse(d.decidedAt)<Date.parse(prev||'1970-01-01T00:00:00Z')) bad('decisions must be in chronological order',['humanDecisions',i,'decidedAt']);
    prev=d.decidedAt;
  });
});
export type ShellReconciliationRecord=z.infer<typeof ShellReconciliationRecordSchema>;
export type HumanShellDecision=z.infer<typeof HumanShellDecisionSchema>;

export type ReconciliationState='AGREED'|'CONTESTED'|'INSUFFICIENT'|'HUMAN_RESOLVED'|'HUMAN_UNKNOWN';
export interface ReconciliationResult {
  state:ReconciliationState;
  label:ShellLabel;
  confidenceCap:'HIGH'|'MEDIUM'|'LOW';
  /** True when the play must stay out of any metric or training set that needs a definitive shell. */
  excludeFromDefinitiveMetrics:boolean;
}

export function reconcileShell(input:unknown):ReconciliationResult {
  const r=ShellReconciliationRecordSchema.parse(input);
  const last=r.humanDecisions.at(-1);
  if(last) return last.label==='UNKNOWN'
    ?{state:'HUMAN_UNKNOWN',label:'UNKNOWN',confidenceCap:'LOW',excludeFromDefinitiveMetrics:true}
    :{state:'HUMAN_RESOLVED',label:last.label,confidenceCap:'HIGH',excludeFromDefinitiveMetrics:false};
  const [a,b]=r.readings;
  if(a.label!=='UNKNOWN'&&a.label===b.label) return {state:'AGREED',label:a.label,confidenceCap:'HIGH',excludeFromDefinitiveMetrics:false};
  const state=a.label!=='UNKNOWN'&&b.label!=='UNKNOWN'?'CONTESTED':'INSUFFICIENT';
  return {state,label:'UNKNOWN',confidenceCap:'MEDIUM',excludeFromDefinitiveMetrics:true};
}

/** True only when a shell-dependent metric/training label lacks a definitive reconciliation for this run. */
export function shellExcludedFromDefinitiveUse(snap:{shellReviews?:ShellReconciliationRecord[];currentAnalysisRunId?:string|null;evidenceVersion?:number}):boolean {
  const runId=snap.currentAnalysisRunId;
  if(!runId) return false;
  const records=snap.shellReviews?.filter(r=>r.analysisRunId===runId&&r.evidenceVersion===(snap.evidenceVersion??1))??[];
  if (!records.length) return false;
  const result=reconciledShellForSnap(snap);
  return !result || result.excludeFromDefinitiveMetrics;
}

/** Read-only analytical view; never persists the human label into the agent's shellPre. */
export function reconciledShellForSnap(snap:{shellReviews?:ShellReconciliationRecord[];currentAnalysisRunId?:string|null;evidenceVersion?:number}):ReconciliationResult|null {
  const records=snap.shellReviews?.filter(r=>r.analysisRunId===snap.currentAnalysisRunId&&r.evidenceVersion===(snap.evidenceVersion??1))??[];
  if(records.length!==1) return null;
  const parsed=ShellReconciliationRecordSchema.safeParse(records[0]);
  return parsed.success ? reconcileShell(parsed.data) : null;
}

/** "1-HIGH", "2 high", "2-High shell" -> label; anything else (including no text) is UNKNOWN. */
export function shellLabelFromText(text:unknown):ShellLabel {
  const m=/\b([12])[- ]HIGH\b/i.exec(String(text??''));
  return m?(`${m[1]}-HIGH` as ShellLabel):'UNKNOWN';
}

export const ShellReviewRequestSchema=z.strictObject({
  label:ShellLabelSchema,
  /** Last frame before the ball moves; only used when this run has no record yet. */
  lastFrameSeconds:seconds,
  frameSeconds:seconds,
  justification:nonEmpty,
  evidenceSufficient:z.boolean()
});
export type ShellReviewRequest=z.infer<typeof ShellReviewRequestSchema>;

/**
 * Returns the snap's records with the coach's decision appended to the record of this execution (created from the
 * agents' stored readings when the run has none). Records of other executions are kept as they are and never mixed.
 */
export function recordShellReview(args:{
  existing:ShellReconciliationRecord[]|undefined;clipId:string;snapId:string;analysisRunId:string;evidenceVersion:number;
  taggerShell:unknown;tacticalText:string|undefined;request:ShellReviewRequest;reviewer:string;decidedAt:string;
}):ShellReconciliationRecord[] {
  const list=args.existing??[];
  const at=list.findIndex(r=>r.analysisRunId===args.analysisRunId&&r.evidenceVersion===args.evidenceVersion);
  const base:ShellReconciliationRecord=at>=0?list[at]:ShellReconciliationRecordSchema.parse({
    schema_version:SHELL_RECONCILIATION_VERSION,clipId:args.clipId,snapId:args.snapId,
    analysisRunId:args.analysisRunId,evidenceVersion:args.evidenceVersion,phase:'PRE_SNAP',
    observation_window:{lastFrameSeconds:args.request.lastFrameSeconds,lookbackSeconds:MAX_LOOKBACK_SECONDS},
    definitionsVersion:'VQC-SHELL-DEFS-01: high-safety candidate >=10 yd behind LOS; last pre-snap frame; lookback <=0.5 s',
    readings:[
      {source:'FILM_TAGGER',label:shellLabelFromText(args.taggerShell),evidence:`snap.shellPre=${String(args.taggerShell??'UNKNOWN')}`,analysisRunId:args.analysisRunId,evidenceVersion:args.evidenceVersion,phase:'PRE_SNAP'},
      {source:'TACTICAL_ANALYST',label:shellLabelFromText(args.tacticalText),evidence:args.tacticalText?.trim().slice(0,400)||'no Tactical Analyst output for this execution',analysisRunId:args.analysisRunId,evidenceVersion:args.evidenceVersion,phase:'PRE_SNAP'}
    ],
    humanDecisions:[]
  });
  const next=appendHumanDecision(base,{
    label:args.request.label,reviewer:args.reviewer,frameSeconds:args.request.frameSeconds,justification:args.request.justification,
    decidedAt:args.decidedAt,phase:'PRE_SNAP',evidenceSufficient:args.request.evidenceSufficient
  });
  return at>=0?list.map((r,i)=>i===at?next:r):[...list,next];
}

/** Appends a human decision to a copy of the record; the agent readings and any earlier decision stay untouched. */
export function appendHumanDecision(record:unknown,decision:unknown):ShellReconciliationRecord {
  const r=ShellReconciliationRecordSchema.parse(record);
  return ShellReconciliationRecordSchema.parse({...r,humanDecisions:[...r.humanDecisions,HumanShellDecisionSchema.parse(decision)]});
}
