import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {FORMATION_ONTOLOGY_PROTOCOL, FORMATION_ONTOLOGY_PROTOCOL_VERSION} from '../server/prompts/formationOntologyProtocol';
import {FILM_TAGGER_SYSTEM_PROMPT,PROMPT_VERSION as TAGGER_VERSION} from '../server/prompts/filmTagger';
import {FORMATION_VERIFIER_SYSTEM_PROMPT,FORMATION_VERIFIER_PROMPT_VERSION} from '../server/prompts/formationVerifier';
import {QC_VALIDATOR_SYSTEM_PROMPT,PROMPT_VERSION as QC_VERSION} from '../server/prompts/qcValidator';
import {FORMATION_TERM_SENSES,analyzeFormationObservation,offenseSideOnScreen} from '../server/football/formationOntologyV1';
import {canonicalFormationFamilyFromGeometry} from '../server/football/formationRules';

const prompts=[FILM_TAGGER_SYSTEM_PROMPT,FORMATION_VERIFIER_SYSTEM_PROMPT,QC_VALIDATOR_SYSTEM_PROMPT];
const source=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

describe('P7-G10.3 additive ontology protocol integration (offline, synthetic)',()=>{
 it('version-tags protocol and every affected prompt for correct lineage',()=>{
  assert.match(FORMATION_ONTOLOGY_PROTOCOL_VERSION,/P7G10\.3/);
  for(const p of [TAGGER_VERSION,FORMATION_VERIFIER_PROMPT_VERSION,QC_VERSION])assert.match(p,/P7G10\.3/);
 });
 it('injects identical shared protocol into Film Tagger, Formation Verifier and QC',()=>{
  for(const p of prompts){
   assert.ok(p.includes(FORMATION_ONTOLOGY_PROTOCOL));
   assert.ok(p.includes(FORMATION_ONTOLOGY_PROTOCOL_VERSION));
  }
 });
 it('keeps orientation rules in all three prompts',()=>{
  for(const p of prompts){
   assert.match(p,/OFFENSE-RELATIVE FORMATION ORIENTATION PROTOCOL/);
   assert.match(p,/OFFENSE-LEFT/);
  }
 });
 it('keeps AT-SNAP numeric family and separate playbook names in all agents',()=>{
  for(const p of prompts){
   assert.match(p,/3X1\/1X3 maps to TRIPS/);
   assert.match(p,/DOUBLES \/ 2x2 family/);
   assert.match(p,/DO NOT establish the team.s unique playbook call/);
  }
 });
 it('requires simultaneous spacing and grouping modifiers instead of a tiny label menu',()=>{
  assert.match(FORMATION_ONTOLOGY_PROTOCOL,/simultaneously present BUNCH, STACK or CONDENSED/);
  assert.match(FORMATION_ONTOLOGY_PROTOCOL,/not a whitelist/i);
 });
 it('does not hallucinate Deuce and Trey formation names from OL blocking terms',()=>{
  assert.match(FORMATION_ONTOLOGY_PROTOCOL,/"Trey" and "Deuce" can also be OFFENSIVE-LINE BLOCKING calls/);
 });
 it('rejects unsupported Double-Tie synonym expansion',()=>{
  assert.match(FORMATION_ONTOLOGY_PROTOCOL,/Double-Tie.*UNVERIFIED/);
 });
 it('teaches all four camera viewpoints without defaulting to horizontal motion',()=>{
  assert.match(FORMATION_ONTOLOGY_PROTOCOL,/bottom-to-top or top-to-bottom/);
  assert.deepEqual(offenseSideOnScreen('TOP_TO_BOTTOM'),{left:'SCREEN_RIGHT',right:'SCREEN_LEFT'});
 });
 it('requires evidence but does not add undocumented JSON output keys',()=>{
  for(const p of prompts){
   assert.match(p,/current schema/);
   assert.match(p,/do not create unsupported JSON keys/);
  }
 });
 it('catalog list is dynamically connected to the documented formation term entries',()=>{
  const terms=[...new Set(FORMATION_TERM_SENSES.filter(t=>t.domain==='FORMATION'&&t.grade!=='UNVERIFIED').map(t=>t.term))];
  for(const term of terms)assert.ok(FORMATION_ONTOLOGY_PROTOCOL.includes(term),term);
 });
 it('preserves numeric geometry compatibility for existing deterministic consumers',()=>{
  const old=canonicalFormationFamilyFromGeometry({atSnapDistribution:'2X2'} as any);
  assert.equal(old,'DOUBLES / 2x2');
  const extended=analyzeFormationObservation({direction:'BOTTOM_TO_TOP',eligibleLeft:2,eligibleRight:2,backfieldEligibleCount:1});
  assert.equal(extended.family,'BALANCED_2X2');
  assert.equal(extended.specificPlaybookName,'UNKNOWN');
 });
 it('does not alter current schema version or persistent types at this stage',()=>{
  assert.match(source('server/schemas/footballSchemas.ts'),/SCHEMA_VERSION = '7\.1\.0'/);
  assert.ok(!source('server/types/football.ts').includes('formationOntologyProtocol'));
 });
 it('keeps D01-D06 private coach labels out of system prompts',()=>{
  for(const p of prompts) {
   assert.doesNotMatch(p,/\bD0[1-6]\b/);
   assert.doesNotMatch(p,/Coach Lessa/);
  }
 });
 it('preserves prior uncertainty and temporal motion constraints',()=>{
  for(const p of prompts){
   assert.match(p,/motion|shift/i);
   assert.match(p,/UNKNOWN/);
   assert.match(p,/T=0/);
  }
 });
});
