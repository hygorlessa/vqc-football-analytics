/**
 * P7-G10.7 — strictly offline integration-release boundary regression.
 * Source-only tests; no cloud accounts, deployment, local media or Firestore I/O.
 */
import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';

const read=(file:string)=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const parent=read('src/components/CoachFormationReferencePanel.tsx');
const endpoints=read('server/routes/api.ts');
const repository=read('server/db/firestoreRepository.ts');
const rules=read('firestore.rules');
const cloud=read('cloudbuild.yaml');
const gate=read('server/football/formationDatasetGateP7G106Audit.ts');
const model=read('server/football/formationDevelopmentComparisonP7G105.ts');

describe('P7-G10.7 cross-branch release and dataset isolation gates',()=>{
  it('never mounts developmental annotation editor without explicit staging-only opt-in',()=>{
    assert.match(parent,/VITE_VQC_ENVIRONMENT\s*===\s*'staging'/);
    assert.match(parent,/VITE_P7G104_ENABLE_EDITOR\s*===\s*'true'/);
    assert.match(parent,/showOntologyEditor&&<FormationOntologyReviewPanel/);
    assert.match(parent,/SingleFrameBenchmarkPanel/);
  });
  it('makes legacy coach-selected HOLDOUT status visibly non-certified',()=>{
    assert.match(parent,/é declarativa, não certifica particionamento cego/);
  });
  it('keeps writer disabled for both production and staging builds by default',()=>{
    assert.match(endpoints,/VQC_P7G104_DEVELOPMENT_WRITES!=='true'/);
    assert.match(endpoints,/analise-de-videos-vqc-staging/);
    assert.doesNotMatch(cloud,/VQC_P7G104_DEVELOPMENT_WRITES/);
    assert.doesNotMatch(cloud,/VITE_P7G104_ENABLE_EDITOR/);
  });
  it('places Firestore identity verification inside the atomic append transaction',()=>{
    const start=repository.indexOf('public static async addFormationOntologyDevelopmentAnnotation');
    const end=repository.indexOf('// ---------------- REVISIONS',start);
    assert.ok(start>=0&&end>start);
    const implementation=repository.slice(start,end);
    assert.match(implementation,/this\.db\.runTransaction/);
    assert.match(implementation,/tx\.get\(snapDoc\)/);
    assert.match(implementation,/tx\.get\(partitionDoc\)/);
    assert.match(implementation,/assessDevelopmentPartitionAttestation/);
    assert.match(implementation,/tx\.create\(annotationDoc,record\)/);
    assert.doesNotMatch(implementation,/tx\.set\(snapDoc|tx\.update\(snapDoc/);
  });
  it('never gives a signed-in Firebase browser access to partition admissions',()=>{
    assert.match(rules,/match \/formationDatasetAttestations\/\{snapId\}/);
    assert.match(rules,/allow read, write: if false/);
    assert.match(gate,/partition!=='DEVELOPMENT'/);
    assert.match(gate,/status!=='APPROVED'/);
    assert.match(gate,/approvedCoachUid!==reviewerUid/);
  });
  it('only scores trusted original-run geometry at a shared snap frame',()=>{
    assert.match(model,/verified\.geometry\?\.classificationMoment!=='AT_SNAP'/);
    assert.match(model,/JSON\.stringify\(model\.geometry\)!==JSON\.stringify\(verified\.geometry\)/);
    assert.match(model,/snapIndices\.has\(i\) && coach\.data\.lineage\.frameIndices\.includes\(i\)/);
    assert.match(model,/Independent original-run model surface provenance not persisted/);
  });
});
