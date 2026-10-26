/**
 * P7-G10.42 — DEVELOPMENT-only bridge to the existing trusted P7-G10.5
 * coach comparison and the P7-G10.40 diagnostic. Pure and read-only:
 * no source film, Firestore, model calls, GOLD/HOLDOUT, or write actions.
 *
 * The trusted scope, snapshot, coach record and dataset attestation must be
 * loaded independently by an authenticated server. This module does NOT
 * authenticate the caller or create any attestation.
 */
import {createHash} from 'node:crypto';
import type {StoredFormationOntologyAnnotation}
 from './formationOntologySubmissionP7G104';
import {FormationOntologyAnnotationSchema} from './formationOntologyAnnotationP7G104';
import {
 compareFormationDevelopment,
 type ModelFormationEvidence,
 type DevelopmentBenchmarkScope,
 type FieldwiseAxisResult
} from './formationDevelopmentComparisonP7G105';
import {
 describeScoutFormationP7G1039,
 type ScoutGeometryNameP7G1039
} from './formationScoutVocabularyP7G1039';
import {
 scoreScoutFormationDiagnosticP7G1040,
 type ScoutBenchmarkReportP7G1040
} from './scoutEvidenceBenchmarkP7G1040';
import {projectScoutPresentationP7G1041}
 from './scoutPresentationProvenanceP7G1041';
import type {FormationCompositionInput,OffensiveSurface}
 from './formationCompositorP7G10';

export type ScoutCoachReviewP7G1042={
 contract:'VQC-P7G10.42-REVIEWED-DEVELOPMENT-SCOUT-CASE-01';
 state:'BLOCKED'|'NOT_COMPARABLE'|'SINGLE_CASE_DIAGNOSTIC';
 reasons:string[];
 reviewedSnapFingerprintSha256:string|null;
 numericDistributionVerdict:'MATCH'|'MISMATCH'|'NOT_COMPARABLE'|'CONTESTED';
 geometryVerdict:'MATCH'|'MISMATCH'|'NOT_COMPARABLE';
 originalComparisonSource:'DEVELOPMENT_ORIGINAL_MODEL_VS_COACH';
 caseDiagnostic:ScoutBenchmarkReportP7G1040|null;
 annotationReviewSource:'COACH_REVIEWED_DEVELOPMENT'|'UNAVAILABLE';
 fieldwiseEvidence:Array<Pick<FieldwiseAxisResult,'axis'|'verdict'|'reason'>>;
 // Explicit deny: a coach-approved label is a reference, not automatic
 // permission to rewrite the model output, publish metrics or view HOLDOUT.
 canRewriteAI:false;canDeploy:false;canSpend:false;
 canAccessHoldout:false;canPublishGroundTruth:false;
};

const no=(state:'BLOCKED'|'NOT_COMPARABLE',reason:string,
  numeric:ScoutCoachReviewP7G1042['numericDistributionVerdict']='NOT_COMPARABLE',
  axes:ScoutCoachReviewP7G1042['fieldwiseEvidence']=[]):ScoutCoachReviewP7G1042=>({
 contract:'VQC-P7G10.42-REVIEWED-DEVELOPMENT-SCOUT-CASE-01',
 state,reasons:[reason],reviewedSnapFingerprintSha256:null,
 numericDistributionVerdict:numeric,geometryVerdict:'NOT_COMPARABLE',
 originalComparisonSource:'DEVELOPMENT_ORIGINAL_MODEL_VS_COACH',
 caseDiagnostic:null,annotationReviewSource:'UNAVAILABLE',
 fieldwiseEvidence:axes,canRewriteAI:false,canDeploy:false,
 canSpend:false,canAccessHoldout:false,canPublishGroundTruth:false
});
const surface=(s:{
 receivingThreats:number|null;attachedTE:number|null;wingOrH:number|null;
 detached:number|null;grouping:'BUNCH'|'STACK'|'CLUSTER'|'NONE'|'UNKNOWN';
 spacing:'WIDE'|'NORMAL'|'CONDENSED'|'NASTY'|'UNKNOWN';
 evidenceFrameIndices:number[];
}):OffensiveSurface=>({
 receivingThreats:s.receivingThreats,attachedTE:s.attachedTE,
 wingThreats:s.wingOrH,detachedThreats:s.detached,
 grouping:s.grouping,spacing:s.spacing,certainty:'OBSERVED',
 evidenceFrameIndices:s.evidenceFrameIndices
});
/** Never create a coach reference from a model guess. */
export function reviewScoutDevelopmentCaseP7G1042(input:{
 coach:StoredFormationOntologyAnnotation;
 model:ModelFormationEvidence;
 scope:DevelopmentBenchmarkScope;
}):ScoutCoachReviewP7G1042{
 const {coach,model,scope}=input;
 if(!coach||!FormationOntologyAnnotationSchema.safeParse(coach.data).success)
  return no('BLOCKED','COACH_ANNOTATION_SCHEMA_INVALID');
 const verified=compareFormationDevelopment(coach,model,scope);
 if(verified.status==='BLOCKED')
  return no('BLOCKED',verified.reasons.join('|')||'DEVELOPMENT_ADMISSION_BLOCKED');
 const preview=projectScoutPresentationP7G1041(scope.trustedSnap);
 if(preview.state!=='CURRENT_AI_GEOMETRY_ONLY')
  return no('NOT_COMPARABLE','SCOUT_MODEL_PROJECTION_NOT_ESTABLISHED');
 const numeric=verified.axes.find(a=>a.axis==='NUMERIC_DISTRIBUTION');
 const axes=verified.axes.map(a=>({
  axis:a.axis,verdict:a.verdict,reason:a.reason
 }));
 if(!numeric||!['MATCH','MISMATCH'].includes(numeric.verdict))
  return no('NOT_COMPARABLE','NO_COMPARABLE_AT_SNAP_DISTRIBUTION',
    numeric?.verdict??'NOT_COMPARABLE',axes);
 const at=coach.data.atSnap;
 if(at.direction==='UNKNOWN'||at.eligibleLeft===null||
    at.eligibleRight===null||at.backfieldEligibleCount===null)
  return no('NOT_COMPARABLE','COACH_RECEIVER_CENSUS_INCOMPLETE',
    numeric.verdict,axes);
 const formation:FormationCompositionInput={
  observed:{
   direction:at.direction,eligibleLeft:at.eligibleLeft,
   eligibleRight:at.eligibleRight,
   backfieldEligibleCount:at.backfieldEligibleCount,
   emptyBackfield:at.emptyBackfield,
   reportedDistribution:`${at.eligibleLeft}X${at.eligibleRight}`
  },
  left:surface(at.left),right:surface(at.right),
  backfield:at.backfield,personnel:at.personnel
 };
 const coachBreakdown=describeScoutFormationP7G1039(formation);
 if(coachBreakdown.status==='CONTESTED'||
    coachBreakdown.status==='UNKNOWN'||
    coachBreakdown.eligibleAccounting!=='COMPLETE_FIVE')
  return no('NOT_COMPARABLE','COACH_REVIEW_GEOMETRY_UNSUPPORTED',
    numeric.verdict,axes);
 const candidate=preview.fieldEvidence;
 if(candidate.geometryFamily.source!=='FORMATION_VERIFIER'||
    candidate.distribution.source!=='FORMATION_VERIFIER')
  return no('NOT_COMPARABLE','NO_INDEPENDENT_MODEL_EVIDENCE',
    numeric.verdict,axes);
 const identity=JSON.stringify([
  coach.ownerId,coach.gameId,coach.snapId
 ]);
 const caseSha256=createHash('sha256').update(identity,'utf8').digest('hex');
 const candidateStatus='PARTIAL' as const;
 const diag=scoreScoutFormationDiagnosticP7G1040([{
  caseSha256,partition:'DEVELOPMENT',
  annotationSource:'COACH_REVIEWED_DEVELOPMENT',
  annotatedVisibility:'KNOWN',
  annotatedFamily:coachBreakdown.geometryFamily,
  annotatedDistribution:coachBreakdown.distribution,
  candidateStatus,
  candidateFamily:candidate.geometryFamily.value as ScoutGeometryNameP7G1039,
  candidateDistribution:candidate.distribution.value
 }]);
 return {
  contract:'VQC-P7G10.42-REVIEWED-DEVELOPMENT-SCOUT-CASE-01',
  state:'SINGLE_CASE_DIAGNOSTIC',reasons:[],
  reviewedSnapFingerprintSha256:caseSha256,
  numericDistributionVerdict:numeric.verdict,
  geometryVerdict:diag.correctlyClassified===1?'MATCH':'MISMATCH',
  originalComparisonSource:'DEVELOPMENT_ORIGINAL_MODEL_VS_COACH',
  caseDiagnostic:diag,
  annotationReviewSource:'COACH_REVIEWED_DEVELOPMENT',
  fieldwiseEvidence:axes,
  canRewriteAI:false,canDeploy:false,canSpend:false,
  canAccessHoldout:false,canPublishGroundTruth:false
 };
}
