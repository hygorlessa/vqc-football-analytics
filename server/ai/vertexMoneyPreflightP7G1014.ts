/**
 * VQC P7-G10.14 — PURE offline conservative Vertex spend preflight.
 *
 * This validates a *proposed* worst-case token reservation against a separately
 * trusted, finite BRL ledger. A proposed reservation is NOT a persisted hold.
 * Caller-supplied money ledgers/rates cannot be considered trusted by this module.
 *
 * NOT CONNECTED to GeminiAIService, Cloud Billing or Firestore; cannot spend.
 * Future server-only admission must atomically consume a reservation in Firestore
 * BEFORE invoking Vertex and cross-check genuine Billing/service spend caps.
 */
import {createHash} from 'node:crypto';
import {z} from 'zod';

const cents=z.number().int().min(0).max(10_000_000_000);
const positiveCents=cents.min(1);
const contract=z.literal('VQC-P7G10.14-CONSERVATIVE-RESERVATION-01');
import {VQC_FLAGSHIP_MODEL} from '../config/flagshipModelPricing';

const sha=z.string().regex(/^[a-f0-9]{64}$/);

export const VertexMoneyPolicySchemaP7G1014=z.object({
 contract,
 operatorApproved:z.literal(true),
 environment:z.literal('staging'),
 projectId:z.literal('analise-de-videos-vqc-staging'),
 modelName:z.literal(VQC_FLAGSHIP_MODEL),
 pricingReferenceId:z.string().min(1).max(160),
 // Trusted operator-provisioned long-context/worst-case non-discounted BRL cents
 // per million *charged* tokens, never coach-editable or VQC default display.
 maxInputCentsPerMillion:positiveCents,
 maxOutputCentsPerMillion:positiveCents,
 maxChargedInputTokens:z.number().int().min(1).max(1_048_576),
 // Reserve absolute model-supported output+thinking ceiling for robustness.
 maxChargedOutputTokens:z.number().int().min(1).max(65_536),
 safetyBufferBps:z.number().int().min(0).max(10_000)
}).strict();
export const VertexMoneyLedgerSchemaP7G1014=z.object({
 contract,
 period:z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/),
 projectId:z.literal('analise-de-videos-vqc-staging'),
 operatorBudgetCapCents:positiveCents,
 settledCents:cents,
 reservedCents:cents,
 // Any unknown charged outcome pauses authorization until independently
 // reconciled; a timed-out request must not be auto-refunded.
 unresolvedChargeCount:z.number().int().min(0).max(10_000),
 usedRequestSha256:z.array(sha).max(20000)
}).strict();
export const VertexMoneyRequestSchemaP7G1014=z.object({
 contract,
 period:z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/),
 projectId:z.literal('analise-de-videos-vqc-staging'),
 ownerId:z.string().min(1).max(200),
 requestId:z.string().min(12).max(220),
 evidenceVersion:z.number().int().min(1),
 modelName:z.literal(VQC_FLAGSHIP_MODEL),
 agent:z.enum([
   'FILM_TAGGER','FORMATION_VERIFIER','FORMATION_TIEBREAK','TACTICAL_ANALYST','QC_VALIDATOR',
   'SCOUT','SPECIAL_TEAMS','MODEL_SMOKE_TEST','SINGLE_FRAME_BENCHMARK'
 ]),
 // Charged media/input upper bounds from a different trusted media preflight.
 // The request cannot lower the separately approved worst-case policy maxima.
 knownInputCeilingTokens:z.number().int().min(1).max(1_048_576),
 knownOutputCeilingTokens:z.number().int().min(1).max(65_536)
}).strict();
export type VertexMoneyPolicyP7G1014=z.infer<typeof VertexMoneyPolicySchemaP7G1014>;
export type VertexMoneyLedgerP7G1014=z.infer<typeof VertexMoneyLedgerSchemaP7G1014>;
export type VertexMoneyRequestP7G1014=z.infer<typeof VertexMoneyRequestSchemaP7G1014>;

export type VertexMoneyPreflightP7G1014={
 status:'REJECTED'|'PENDING_ATOMIC_SERVER_RESERVATION';
 code:string;
 reservationCents:number|null;
 requestSha256:string|null;
};
const reject=(code:string):VertexMoneyPreflightP7G1014=>({
 status:'REJECTED',code,reservationCents:null,requestSha256:null
});

export function conservativeVertexLiabilityCentsP7G1014(
 policy:VertexMoneyPolicyP7G1014
):number{
 const p=VertexMoneyPolicySchemaP7G1014.parse(policy);
 // Use BigInt: ceiling avoids rounding down BRL cents. No discount, cache
 // saving, promotional credits or assumed cheaper context tier are applied.
 const numerator=
   BigInt(p.maxChargedInputTokens)*BigInt(p.maxInputCentsPerMillion)+
   BigInt(p.maxChargedOutputTokens)*BigInt(p.maxOutputCentsPerMillion);
 const scaled=numerator*BigInt(10_000+p.safetyBufferBps);
 const divisor=10_000_000_000n;
 const upper=(scaled+divisor-1n)/divisor;
 if(upper<=0n||upper>BigInt(Number.MAX_SAFE_INTEGER))
   throw new Error('UNSAFE_VERTEX_COST_BOUND');
 return Number(upper);
}
/**
 * Deliberate conservative behavior: requests use the independently trusted
 * *policy's* full maximum input/output, NOT unverified cheaper caller limits.
 * This may over-reserve but never accepts a false low media-token estimate.
 */
export function planVertexMoneyReservationP7G1014(input:{
 policy:unknown;ledger:unknown;request:unknown;
 /** Server-operator-approved staging mode; pending amounts stay fully held. */
 allowMultipleHeldReservations?:boolean;
}):VertexMoneyPreflightP7G1014{
 const policy=VertexMoneyPolicySchemaP7G1014.safeParse(input.policy);
 const ledger=VertexMoneyLedgerSchemaP7G1014.safeParse(input.ledger);
 const request=VertexMoneyRequestSchemaP7G1014.safeParse(input.request);
 if(!policy.success||!ledger.success||!request.success)
   return reject('INVALID_OR_UNTRUSTED_MONEY_INPUT');
 const p=policy.data,l=ledger.data,r=request.data;
 if(p.projectId!==l.projectId||r.projectId!==l.projectId||
    p.modelName!==r.modelName||l.period!==r.period)
   return reject('MONEY_PROJECT_PERIOD_MODEL_MISMATCH');
 // Default retains one-inference-at-a-time until reconciliation.
 // Operator staging mode may accept more calls ONLY if the full unknown
 // liabilities remain reserved inside the same global hard cap.
 if(l.unresolvedChargeCount>0 && input.allowMultipleHeldReservations!==true)
   return reject('UNKNOWN_CHARGE_REQUIRES_RECONCILIATION');
 if(r.knownInputCeilingTokens>p.maxChargedInputTokens||
    r.knownOutputCeilingTokens>p.maxChargedOutputTokens)
   return reject('REQUEST_EXCEEDS_TRUSTED_TOKEN_ENVELOPE');
 const requestSha256=createHash('sha256').update(
   JSON.stringify([r.projectId,r.period,r.ownerId,r.requestId,r.evidenceVersion,
     r.modelName,r.agent]),'utf8').digest('hex');
 if(new Set(l.usedRequestSha256).size!==l.usedRequestSha256.length)
   return reject('CORRUPTED_MONEY_NONCE_LEDGER');
 if(l.usedRequestSha256.includes(requestSha256))
   return reject('DUPLICATE_PAID_REQUEST_REQUIRES_EXISTING_RECEIPT');
 let cost:number;
 try{cost=conservativeVertexLiabilityCentsP7G1014(p);}
 catch{return reject('MONEY_MAX_LIABILITY_UNAVAILABLE');}
 const total=BigInt(l.settledCents)+BigInt(l.reservedCents)+BigInt(cost);
 if(total>BigInt(l.operatorBudgetCapCents))
   return reject('GLOBAL_OPERATOR_BUDGET_EXHAUSTED');
 return {
   status:'PENDING_ATOMIC_SERVER_RESERVATION',
   code:'NO_MONEY_OR_VERTEX_AUTHORITY',
   reservationCents:cost,
   requestSha256
 };
}
