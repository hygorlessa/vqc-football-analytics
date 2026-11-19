/**
 * P7-G10.26: fail-closed, staging-only admission envelope for paid Gemini.
 * Pure configuration validation; never creates credentials or calls Vertex.
 * No caller-provided coach pricing, untrusted boolean admission or fallback.
 */
import {createHash} from 'node:crypto';
import {VQC_FLAGSHIP_MODEL,gateCeilingsFor} from '../config/flagshipModelPricing';
import type {AiCostAgent} from '../analytics/costIntelligence';
import type {VertexMoneyRequestP7G1014} from '../ai/vertexMoneyPreflightP7G1014';

export type PaidVertexContextP7G1026={
  ownerId:string;gameId:string|null;snapId:string|null;
  analysisRunId:string|null;agent:AiCostAgent;modelName:string;
  /** Stable, authenticated operation identity, not a per-attempt random UUID. */
  requestId?:string;
  evidenceVersion?:number;
};
type OperatorSettings={
  VQC_ENVIRONMENT?:string;
  GCP_PROJECT_ID?:string;
  VQC_VERTEX_PAID_ADMISSION?:string;
  VQC_VERTEX_PINNED_POLICY_SHA256?:string;
  VQC_VERTEX_MONTHLY_HARD_CAP_CENTS?:string;
  /** Operator-only staged permission to hold multiple fully reserved charges. */
  VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS?:string;
};
/**
 * Same (owner, game, snap, evidence, run, agent) => same nonce across
 * retries of that SAME authorized run. A newly minted analysisRunId is a
 * distinct operation; upstream job idempotency still needs certification.
 */
export function derivePaidVertexStageRequestIdP7G1026(
  snap:{ownerId?:string;gameId:string;snapId:string},
  analysisRunId:string|undefined|null,
  evidenceVersion:number,
  agent:AiCostAgent
):string|undefined{
  if(!snap.ownerId||!snap.gameId||!snap.snapId||!analysisRunId||
     !Number.isSafeInteger(evidenceVersion)||evidenceVersion<1)
    return undefined;
  return 'VQC-'+createHash('sha256').update(JSON.stringify([
    snap.ownerId,snap.gameId,snap.snapId,evidenceVersion,analysisRunId,agent
  ]),'utf8').digest('hex');
}
export class PaidVertexAdmissionErrorP7G1026 extends Error{
  constructor(public readonly code:string){
    super(code);this.name='PaidVertexAdmissionErrorP7G1026';
  }
}
const deny=(code:string):never=>{throw new PaidVertexAdmissionErrorP7G1026(code);};
export function preparePaidVertexAdmissionP7G1026(input:{
  context:PaidVertexContextP7G1026;
  settings:OperatorSettings;
  actualProjectId:string|undefined;
  now:Date;
}):{request:VertexMoneyRequestP7G1014;policySha256:string;maxMonthlyCapCents:number;
    allowMultipleHeldReservations:boolean}{
  const {context:c,settings:s,actualProjectId,now}=input;
  if(s.VQC_VERTEX_PAID_ADMISSION!=='AUTHORIZED_STAGING_ONLY'||
     s.VQC_ENVIRONMENT!=='staging'||
     s.GCP_PROJECT_ID!=='analise-de-videos-vqc-staging'||
     actualProjectId!=='analise-de-videos-vqc-staging')
    return deny('VQC_PAID_VERTEX_NOT_AUTHORIZED_FOR_STAGING');
  const digest=s.VQC_VERTEX_PINNED_POLICY_SHA256;
  const cap=s.VQC_VERTEX_MONTHLY_HARD_CAP_CENTS;
  if(!digest||!/^[a-f0-9]{64}$/.test(digest)||
     !cap||!/^\d+$/.test(cap)||!Number.isSafeInteger(Number(cap))||
     Number(cap)<1||Number(cap)>10_000_000_000)
    return deny('VQC_PAID_VERTEX_TRUSTED_OPERATOR_POLICY_REQUIRED');
  if(!(now instanceof Date)||!Number.isFinite(now.getTime()))
    return deny('VQC_PAID_VERTEX_INVALID_UTC_TIME');
  if(c.modelName!==VQC_FLAGSHIP_MODEL)
    return deny('VQC_PAID_VERTEX_UNAPPROVED_MODEL');
  if(!c.ownerId?.trim()||c.ownerId.length>200||
     !c.requestId||c.requestId.length<12||c.requestId.length>220||
     !Number.isSafeInteger(c.evidenceVersion)||!c.evidenceVersion||
     c.evidenceVersion<1)
    return deny('VQC_PAID_VERTEX_STABLE_REQUEST_EVIDENCE_REQUIRED');
  if(!['FILM_TAGGER','FORMATION_VERIFIER','FORMATION_TIEBREAK','TACTICAL_ANALYST','QC_VALIDATOR',
    'SCOUT','SPECIAL_TEAMS','MODEL_SMOKE_TEST','SINGLE_FRAME_BENCHMARK'].includes(c.agent))
    return deny('VQC_PAID_VERTEX_AGENT_UNAPPROVED');
  if(['FILM_TAGGER','FORMATION_VERIFIER','FORMATION_TIEBREAK','TACTICAL_ANALYST','QC_VALIDATOR',
       'SINGLE_FRAME_BENCHMARK'].includes(c.agent) &&
     (!c.snapId||!c.gameId||!c.analysisRunId))
    return deny('VQC_PAID_VERTEX_SNAP_RUN_LINEAGE_REQUIRED');
  // This relaxes only the global single-outstanding-call pause. Every
  // unsettled call keeps its full held cents; the pinned monthly cap and
  // transaction still apply. Invalid/absent value stays fail-closed.
  const allowMultipleHeldReservations=
    s.VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS==='AUTHORIZED_STAGING_WITHIN_HARD_CAP';
  const period=now.toISOString().slice(0,7);
  return {
    request:{
      contract:'VQC-P7G10.14-CONSERVATIVE-RESERVATION-01',
      period,projectId:'analise-de-videos-vqc-staging',
      ownerId:c.ownerId,requestId:c.requestId,
      evidenceVersion:c.evidenceVersion,modelName:VQC_FLAGSHIP_MODEL,
      agent:c.agent,
      // Every attempt charges against the full trusted model envelope:
      // no attacker-supplied cheap token estimate can lower the reserve.
      knownInputCeilingTokens:gateCeilingsFor(VQC_FLAGSHIP_MODEL).input,
      knownOutputCeilingTokens:gateCeilingsFor(VQC_FLAGSHIP_MODEL).output
    },
    policySha256:digest,maxMonthlyCapCents:Number(cap),
    allowMultipleHeldReservations
  };
}
