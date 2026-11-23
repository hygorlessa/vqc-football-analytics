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

/** Appends a human decision to a copy of the record; the agent readings and any earlier decision stay untouched. */
export function appendHumanDecision(record:unknown,decision:unknown):ShellReconciliationRecord {
  const r=ShellReconciliationRecordSchema.parse(record);
  return ShellReconciliationRecordSchema.parse({...r,humanDecisions:[...r.humanDecisions,HumanShellDecisionSchema.parse(decision)]});
}
