/**
 * Read-only, operator-launched staging finance verification.
 *
 * This is NOT credential provisioning, budget creation, reconciliation,
 * deployment, a paid Vertex invocation or proof of cloud credits.
 */
import {Firestore} from '@google-cloud/firestore';
import {
  VertexMoneyPolicySchemaP7G1014,
  VertexMoneyLedgerSchemaP7G1014,
  conservativeVertexLiabilityCentsP7G1014
} from '../../server/ai/vertexMoneyPreflightP7G1014';
import {pinnedVertexPolicyDigestP7G1025}
  from '../../server/ai/vertexAtomicReservationP7G1025';

const PROJECT='analise-de-videos-vqc-staging';
const PROJECT_NUMBER='86434161634';
const deny=(message:string):never=>{throw new Error('VQC_STAGING_VERTEX_PREFLIGHT_'+message);};
function mainArgs():{cap:number;pin:string}{
  const args=process.argv.slice(2);
  if(args.length!==2)deny('ARGS_REQUIRED');
  const [rawCap,pin]=args;
  if(!/^[1-9][0-9]*$/.test(rawCap)||!/^[a-f0-9]{64}$/.test(pin))
    deny('CAP_OR_PIN_INVALID');
  const cap=Number(rawCap);
  if(!Number.isSafeInteger(cap)||cap>10_000_000_000)
    deny('CAP_OUT_OF_RANGE');
  return {cap,pin};
}
const {cap,pin}=mainArgs();
if(process.env.VQC_ENVIRONMENT!=='staging'||
   process.env.GCP_PROJECT_ID!==PROJECT||
   process.env.GOOGLE_CLOUD_PROJECT!==PROJECT||
   process.env.GCP_PROJECT_NUMBER!==PROJECT_NUMBER)
  deny('PROJECT_ISOLATION_FAILED');
if(process.env.FIRESTORE_EMULATOR_HOST||
   process.env.FIREBASE_AUTH_EMULATOR_HOST||
   process.env.GCP_SERVICE_ACCOUNT_KEY||
   process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON)
  deny('UNSUPPORTED_EMULATOR_OR_JSON_CREDENTIAL');
if(process.env.GOOGLE_APPLICATION_CREDENTIALS &&
   !process.env.GOOGLE_APPLICATION_CREDENTIALS.trim())
  deny('BAD_ADC_PATH');

const db=new Firestore({projectId:PROJECT,ignoreUndefinedProperties:true});
try{
  const period=new Date().toISOString().slice(0,7);
  const [policyDoc,ledgerDoc]=await Promise.all([
    db.collection('vertexBudgetPolicies')
      .doc('staging-gemini-3.1-pro-preview').get(),
    db.collection('vertexBudgetLedgers')
      .doc(PROJECT+'_'+period).get()
  ]);
  if(!policyDoc.exists||!ledgerDoc.exists)
    deny('POLICY_OR_LEDGER_NOT_PROVISIONED');
  const policyParsed=VertexMoneyPolicySchemaP7G1014.safeParse(policyDoc.data());
  const ledgerParsed=VertexMoneyLedgerSchemaP7G1014.safeParse(ledgerDoc.data());
  if(!policyParsed.success)
    throw new Error('VQC_STAGING_VERTEX_PREFLIGHT_POLICY_INVALID');
  if(!ledgerParsed.success)
    throw new Error('VQC_STAGING_VERTEX_PREFLIGHT_LEDGER_INVALID');
  const policy=policyParsed.data;
  const ledger=ledgerParsed.data;
  if(pinnedVertexPolicyDigestP7G1025(policy)!==pin)
    deny('POLICY_PIN_MISMATCH');
  if(ledger.projectId!==PROJECT||ledger.period!==period ||
     ledger.operatorBudgetCapCents!==cap)
    deny('LEDGER_CAP_MISMATCH');
  if(policy.maxChargedInputTokens!==1_048_576||
     policy.maxChargedOutputTokens!==65_536)
    deny('MODEL_TOKEN_BOUNDS_NOT_FULL');
  if(/^SYNTHETIC|^TEST|DEMO/i.test(policy.pricingReferenceId))
    deny('TEST_PRICING_IS_NOT_REAL_OPERATOR_POLICY');
  const reserve=conservativeVertexLiabilityCentsP7G1014(policy);
  if(reserve>cap)deny('SINGLE_CALL_EXCEEDS_CAP');
  if(ledger.settledCents+ledger.reservedCents>cap)
    deny('LEDGER_ALREADY_OVER_CAP');
  const remaining=cap-ledger.settledCents-ledger.reservedCents;
  process.stdout.write(JSON.stringify({
    state:'VQC_STAGING_FINANCE_PREFLIGHT_PASS',
    projectId:PROJECT,period,
    pinnedPolicySha256:pin,
    capCents:cap,reservationPerFullEnvelopeCents:reserve,
    remainingCapacityCents:remaining,
    unresolvedChargeCount:ledger.unresolvedChargeCount,
    firstInvocationBudgetAdmissible:remaining>=reserve,
    // Authorization to run paid Gemini also requires real media custody,
    // IAM, actual billing confirmation and an approved deployment.
    billingCreditsVerified:false,
    paidInferencePerformed:false
  })+'\n');
}finally{
  await db.terminate();
}
