/**
 * VQC P7-G10.20: offline, read-only paired experiment to test whether a
 * coach-declared camera hint changes SAME-FRAME football classification.
 *
 * No Vertex calls, training, firestore, private film reads, budget reservations,
 * user access authorization or human-reference verification occur here.
 * Upstream MUST independently prove trusted original-run outputs & coach labels.
 */
import {z} from 'zod';
import {SingleFramePredictionSchema} from '../analytics/singleFrameBenchmark';
import {CameraAngleSchema} from '../analytics/filmIngestContext';

export const CAMERA_HINT_EXPERIMENT_CONTRACT='VQC-P7G10.20-CAMERA-HINT-PAIRED-01' as const;
const sha=z.string().regex(/^[0-9a-fA-F]{64}$/);
const id=z.string().min(1).max(160);
const formation=z.enum(['TRIPS LEFT','TRIPS RIGHT','DOUBLES 2X2','UNKNOWN']);

const ObservationIdentitySchema=z.object({
  ownerId:id,gameId:id,canonicalSnapId:id,
  sourceVideoSha256:sha,frameSha256:sha,
  frameIndex:z.number().int().min(0).max(99),
  cameraAngle:CameraAngleSchema
}).strict();
const ArmSchema=z.object({
  analysisRunId:id,
  modelId:id,
  promptTemplateSha256:sha,
  generationConfigSha256:sha,
  frameSha256:sha,
  hintMode:z.enum(['NO_CAMERA_HINT','COACH_CAMERA_HINT']),
  /** The model's full validated original-run result; null means no valid result. */
  prediction:SingleFramePredictionSchema.nullable()
}).strict();
export const CameraHintPairedObservationSchema=z.object({
  partition:z.literal('DEVELOPMENT'),
  identity:ObservationIdentitySchema,
  independentCoachReference:z.object({
    referenceId:id,reviewerId:id,
    formation,
    evidenceFrameSha256:sha,
    reviewStatus:z.literal('COACH_REVIEWED')
  }).strict(),
  baseline:ArmSchema,
  cameraHinted:ArmSchema
}).strict();
export type CameraHintPairedObservation=z.infer<typeof CameraHintPairedObservationSchema>;

export type CameraHintPairPolicy={
  minDistinctSnaps:number;
  minDistinctGames:number;
  minKnownReferenceCoverage:number;
  minHintedResolvedCoverage:number;
  minDiscordantPairs:number;
};
export const CAMERA_HINT_PAIR_POLICY:Readonly<CameraHintPairPolicy>=Object.freeze({
  minDistinctSnaps:50,minDistinctGames:5,
  minKnownReferenceCoverage:0.8,minHintedResolvedCoverage:0.8,
  minDiscordantPairs:20
});
export type CameraHintPairedCounts={
  total:number;
  knownReference:number;
  unscorableReference:number;
  uninformativeAngle:number;
  baselineResolved:number;
  hintedResolved:number;
  baselineStrictCorrect:number;
  hintedStrictCorrect:number;
  bothCorrect:number;
  baselineOnlyCorrect:number;
  hintOnlyCorrect:number;
  bothNotCorrect:number;
  baselineUnknownOrInvalid:number;
  hintedUnknownOrInvalid:number;
};
export type CameraHintPairedSlice=CameraHintPairedCounts & {
  label:string;
  baselineResolvedCoverage:number|null;
  hintedResolvedCoverage:number|null;
  baselineStrictAccuracy:number|null;
  hintedStrictAccuracy:number|null;
  improvementPercentagePoints:number|null;
  discordantPairs:number;
  hintOnlyShareOfDiscordant:number|null;
};
export type CameraHintGateCode=
 'INSUFFICIENT_SNAPS'|'INSUFFICIENT_GAMES'|'LOW_KNOWN_REFERENCE_COVERAGE'|
 'LOW_HINT_RESOLVED_COVERAGE'|'INSUFFICIENT_DISCORDANT_PAIRS'|
 'UNINFORMATIVE_CAMERA_ANGLE'|'NO_MEASURED_STRICT_GAIN';
export type CameraHintPairedReport={
  contract:typeof CAMERA_HINT_EXPERIMENT_CONTRACT;
  partition:'DEVELOPMENT';
  certification:'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT';
  verdict:'INSUFFICIENT_PAIRED_EVIDENCE'|'PROVISIONAL_GAIN_NOT_CAUSAL_OR_CERTIFIED';
  comparison:'SAME_ORIGINAL_FRAME_BASELINE_VS_COACH_CAMERA_HINT';
  totals:CameraHintPairedSlice;
  distinctSnaps:number;
  distinctGames:number;
  byCamera:CameraHintPairedSlice[];
  byGame:CameraHintPairedSlice[];
  gates:CameraHintGateCode[];
  caveats:readonly string[];
};

function counts():CameraHintPairedCounts{
 return {total:0,knownReference:0,unscorableReference:0,uninformativeAngle:0,
 baselineResolved:0,hintedResolved:0,baselineStrictCorrect:0,hintedStrictCorrect:0,
 bothCorrect:0,baselineOnlyCorrect:0,hintOnlyCorrect:0,bothNotCorrect:0,
 baselineUnknownOrInvalid:0,hintedUnknownOrInvalid:0};
}
const rate=(n:number,d:number):number|null=>d===0?null:Number((n/d).toFixed(6));
function slice(label:string,c:CameraHintPairedCounts):CameraHintPairedSlice{
  const baselineStrictAccuracy=rate(c.baselineStrictCorrect,c.knownReference);
  const hintedStrictAccuracy=rate(c.hintedStrictCorrect,c.knownReference);
  const discordantPairs=c.baselineOnlyCorrect+c.hintOnlyCorrect;
  return {...c,label,baselineResolvedCoverage:rate(c.baselineResolved,c.knownReference),
   hintedResolvedCoverage:rate(c.hintedResolved,c.knownReference),
   baselineStrictAccuracy,hintedStrictAccuracy,
   improvementPercentagePoints:baselineStrictAccuracy===null||hintedStrictAccuracy===null
    ?null:Number(((hintedStrictAccuracy-baselineStrictAccuracy)*100).toFixed(4)),
   discordantPairs,hintOnlyShareOfDiscordant:rate(c.hintOnlyCorrect,discordantPairs)};
}
function validPolicy(p:CameraHintPairPolicy):boolean{
 return Number.isSafeInteger(p.minDistinctSnaps)&&p.minDistinctSnaps>0&&
 Number.isSafeInteger(p.minDistinctGames)&&p.minDistinctGames>0&&
 Number.isSafeInteger(p.minDiscordantPairs)&&p.minDiscordantPairs>0&&
 Number.isFinite(p.minKnownReferenceCoverage)&&p.minKnownReferenceCoverage>0&&
 p.minKnownReferenceCoverage<=1&&Number.isFinite(p.minHintedResolvedCoverage)&&
 p.minHintedResolvedCoverage>0&&p.minHintedResolvedCoverage<=1;
}
function push(c:CameraHintPairedCounts,ob:CameraHintPairedObservation):void{
 c.total++;
 const angle=ob.identity.cameraAngle;
 if(angle==='UNKNOWN'||angle==='OTHER')c.uninformativeAngle++;
 const expected=ob.independentCoachReference.formation;
 if(expected==='UNKNOWN'){c.unscorableReference++;return;}
 c.knownReference++;
 const before=ob.baseline.prediction?.formation;
 const after=ob.cameraHinted.prediction?.formation;
 if(before&&before!=='UNKNOWN')c.baselineResolved++;
 else c.baselineUnknownOrInvalid++;
 if(after&&after!=='UNKNOWN')c.hintedResolved++;
 else c.hintedUnknownOrInvalid++;
 const b=before===expected,h=after===expected;
 if(b)c.baselineStrictCorrect++;
 if(h)c.hintedStrictCorrect++;
 if(b&&h)c.bothCorrect++;
 else if(b)c.baselineOnlyCorrect++;
 else if(h)c.hintOnlyCorrect++;
 else c.bothNotCorrect++;
}
/**
 * FAIL-CLOSED pair construction. The only intended change is the camera hint.
 * External signed custody of the human reference, model prompt and media is
 * mandatory before use on genuine DEVELOPMENT film.
 *
 * In particular, setting the human review flag in a JSON document does NOT
 * prove human review actually occurred.
 */
export function evaluateCameraHintPairedDevelopment(
  raw:readonly unknown[],
  policy:CameraHintPairPolicy=CAMERA_HINT_PAIR_POLICY
):CameraHintPairedReport{
 if(!Array.isArray(raw)||raw.length>20000||!validPolicy(policy))
   throw Error('CAMERA_PAIR_INPUT_OR_POLICY_INVALID');
 const uniqueSnap=new Set<string>(),uniqueRun=new Set<string>(),
       games=new Set<string>();
 const totals=counts(),cams=new Map<string,CameraHintPairedCounts>(),
       perGame=new Map<string,CameraHintPairedCounts>();
 for(const item of raw){
   const ob=CameraHintPairedObservationSchema.parse(item);
   const {identity,baseline,cameraHinted,independentCoachReference:ref}=ob;
   const snapKey=JSON.stringify([identity.ownerId,identity.gameId,identity.canonicalSnapId]);
   if(uniqueSnap.has(snapKey))throw Error('CAMERA_PAIR_DUPLICATE_SNAP');
   uniqueSnap.add(snapKey);
   if(baseline.analysisRunId===cameraHinted.analysisRunId||
      uniqueRun.has(baseline.analysisRunId)||uniqueRun.has(cameraHinted.analysisRunId))
      throw Error('CAMERA_PAIR_REPLAYED_OR_SHARED_RUN');
   uniqueRun.add(baseline.analysisRunId);uniqueRun.add(cameraHinted.analysisRunId);
   if(baseline.hintMode!=='NO_CAMERA_HINT'||cameraHinted.hintMode!=='COACH_CAMERA_HINT')
     throw Error('CAMERA_PAIR_ARM_LABELS_INVALID');
   if(baseline.modelId!==cameraHinted.modelId||
      baseline.promptTemplateSha256.toLowerCase()!==cameraHinted.promptTemplateSha256.toLowerCase()||
      baseline.generationConfigSha256.toLowerCase()!==cameraHinted.generationConfigSha256.toLowerCase())
     throw Error('CAMERA_PAIR_UNCONTROLLED_MODEL_CONFIG');
   if(baseline.frameSha256.toLowerCase()!==identity.frameSha256.toLowerCase()||
      cameraHinted.frameSha256.toLowerCase()!==identity.frameSha256.toLowerCase()||
      ref.evidenceFrameSha256.toLowerCase()!==identity.frameSha256.toLowerCase())
     throw Error('CAMERA_PAIR_DIFFERENT_FRAME_OR_REFERENCE');
   if(ref.reviewerId===identity.ownerId)
     throw Error('CAMERA_PAIR_REVIEWER_NOT_INDEPENDENT');
   const gameKey=JSON.stringify([identity.ownerId,identity.gameId]);
   games.add(gameKey);
   push(totals,ob);
   if(!cams.has(identity.cameraAngle))cams.set(identity.cameraAngle,counts());
   push(cams.get(identity.cameraAngle)!,ob);
   if(!perGame.has(gameKey))perGame.set(gameKey,counts());
   push(perGame.get(gameKey)!,ob);
 }
 const overall=slice('ALL_DEVELOPMENT_CAMERA_PAIRS',totals),gates:CameraHintGateCode[]=[];
 if(uniqueSnap.size<policy.minDistinctSnaps)gates.push('INSUFFICIENT_SNAPS');
 if(games.size<policy.minDistinctGames)gates.push('INSUFFICIENT_GAMES');
 if((rate(totals.knownReference,totals.total)??0)<policy.minKnownReferenceCoverage)
   gates.push('LOW_KNOWN_REFERENCE_COVERAGE');
 if((overall.hintedResolvedCoverage??0)<policy.minHintedResolvedCoverage)
   gates.push('LOW_HINT_RESOLVED_COVERAGE');
 if(overall.discordantPairs<policy.minDiscordantPairs)
   gates.push('INSUFFICIENT_DISCORDANT_PAIRS');
 if(totals.uninformativeAngle>0)gates.push('UNINFORMATIVE_CAMERA_ANGLE');
 if(overall.improvementPercentagePoints===null||overall.improvementPercentagePoints<=0)
   gates.push('NO_MEASURED_STRICT_GAIN');
 return {
   contract:CAMERA_HINT_EXPERIMENT_CONTRACT,partition:'DEVELOPMENT',
   certification:'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT',
   verdict:gates.length?'INSUFFICIENT_PAIRED_EVIDENCE':'PROVISIONAL_GAIN_NOT_CAUSAL_OR_CERTIFIED',
   comparison:'SAME_ORIGINAL_FRAME_BASELINE_VS_COACH_CAMERA_HINT',
   totals:overall,distinctSnaps:uniqueSnap.size,distinctGames:games.size,
   byCamera:[...cams].sort(([a],[b])=>a.localeCompare(b)).map(([name,c])=>slice(name,c)),
   byGame:[...perGame].sort(([a],[b])=>a.localeCompare(b)).map(([name,c])=>slice(name,c)),
   gates,caveats:[
    'Reported human-coach independence, signed source lineage and blind label exclusion require external verification; this pure aggregator is not an authority.',
    'Same media hash, model, prompt template and generation config do not prove the only effective prompt difference was the camera hint; externally audit requests.',
    'Baseline and hinted runs must be interleaved/randomized against model drift; stochasticity and order effects are not controlled here.',
    'Strict accuracy counts UNKNOWN, abstentions and malformed outputs as not correct, not as confirmed hallucinations; report resolved coverage separately.',
    'Pairs with UNKNOWN human reference never enter an accuracy denominator; denominator coverage includes these pairs.',
    'A positive pilot delta is descriptive only, not causal evidence, scientific significance, training success or generalization to other cameras.',
    'Cameras and games have correlated snaps; use matched game-level bootstrap and independently held-out evaluation for scientific claims.',
    'Formation categories are limited to existing single-frame contract. This does not measure per-player detection, identity, blocking, routes, defensive coverage or motion.',
    'Never train on or tune to protected GOLD/HOLDOUT; access to DEVELOPMENT originals and optional credit spending are distinct approvals.'
   ]
 };
}
