import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';

const read=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const parent=read('src/components/CoachFormationReferencePanel.tsx');
const ui=read('src/components/FormationOntologyReviewPanel.tsx');
const client=read('src/api/client.ts');
const routes=read('server/routes/api.ts');
const store=read('server/db/firestoreRepository.ts');
const submission=read('server/football/formationOntologySubmissionP7G104.ts');

describe('P7-G10.4 coach UI and isolated API wiring — static regression gate',()=>{
 it('mounts the detailed editor in the existing coach panel without removing legacy form',()=>{
  assert.match(parent,/FormationOntologyReviewPanel/);
  assert.match(parent,/SingleFrameBenchmarkPanel/);
  assert.match(parent,/createCoachFormationReference/);
  assert.match(parent,/TRIPS LEFT.*TRIPS RIGHT.*DOUBLES 2X2.*UNKNOWN/);
 });
 it('exposes direction, both sides and frame evidence selection in UI',()=>{
  assert.match(ui,/Direção do ataque na imagem/);
  assert.match(ui,/Esquerda ofensiva/);assert.match(ui,/Direita ofensiva/);
  assert.match(ui,/Frame da execução atual/);assert.match(ui,/evidenceFrameIndices/);
 });
 it('does not silently promote unchecked annotations into coach reviewed',()=>{
  assert.match(ui,/reviewState:reviewed\?'COACH_REVIEWED':'DRAFT'/);
  assert.match(ui,/Revisei ambos os lados/);
 });
 it('uses documented formation-name senses but retains custom unresolved terms',()=>{
  assert.match(ui,/FORMATION_TERM_SENSES/);
  assert.match(ui,/UNRESOLVED_TERM/);
  assert.match(ui,/Double-Tie/);
 });
 it('uses distinct, typed client get and create APIs',()=>{
  assert.match(client,/getFormationOntologyAnnotations/);
  assert.match(client,/createFormationOntologyAnnotation/);
  assert.match(client,/formation-ontology-annotations/);
 });
 it('enforces authenticated snap access on both endpoints',()=>{
  assert.match(routes,/router\.get\('\/snaps\/:id\/formation-ontology-annotations'/);
  assert.match(routes,/router\.post\('\/snaps\/:id\/formation-ontology-annotations'/);
  assert.match(routes,/FirestoreRepository\.getSnapById\(uid,req\.params\.id\)/);
 });
 it('fails closed when explicit development write flag is absent',()=>{
  assert.match(routes,/VQC_P7G104_DEVELOPMENT_WRITES/);
  assert.match(routes,/ONTOLOGY_WRITES_DISABLED/);
  assert.match(routes,/analise-de-videos-vqc-staging/);
 });
 it('never writes the legacy coach reference collection in its new repository methods',()=>{
  const anchor=store.indexOf('public static async getFormationOntologyDevelopmentAnnotations');
  const end=store.indexOf('  // ---------------- REVISIONS ----------------',anchor);
  assert.ok(anchor>0&&end>anchor);
  const segment=store.slice(anchor,end);
  assert.match(segment,/formationOntologyDevelopmentAnnotations/);
  assert.doesNotMatch(segment,/collection\('coachFormationReferences'\)/);
  assert.doesNotMatch(segment,/tx\.update\(/);
  assert.match(segment,/tx\.create\(/);
  assert.match(segment,/tx\.get\(snapDoc\)/);
 });
 it('rejects HOLDOUT, stale lineage and fake hashes in submission validation',()=>{
  assert.match(submission,/DEVELOPMENT_COACH_ONLY/);
  assert.match(submission,/STALE_FORMATION_EVIDENCE/);
  assert.match(submission,/UNVERIFIED_SOURCE_HASH/);
 });
 it('requires at-snap evidence when asserting COACH_REVIEWED',()=>{
  assert.match(submission,/COACH_REVIEW_NEEDS_SNAP_FRAME/);
 });
 it('does not route new writes to Gemini or external media services',()=>{
  const start=routes.indexOf("router.post('/snaps/:id/formation-ontology-annotations'");
  const end=routes.indexOf("router.get('/snaps/:id/coach-formation-references'",start);
  assert.ok(start>0&&end>start);
  const part=routes.slice(start,end);
  assert.doesNotMatch(part,/GeminiAIService|CloudStorageService|Vertex|runFormationVerifier/);
 });
});
