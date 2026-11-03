import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {FORMATION_ORIENTATION_PROTOCOL} from '../server/prompts/formationOrientationProtocol';
const source=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
const tagger=readFileSync(new URL('../server/prompts/filmTagger.ts',import.meta.url),'utf8');
const verifier=readFileSync(new URL('../server/prompts/formationVerifier.ts',import.meta.url),'utf8');
const qc=readFileSync(new URL('../server/prompts/qcValidator.ts',import.meta.url),'utf8');
describe('VQC orientation protocol and neutral schema examples',()=>{
  it('defines sides relative to offense facing defense, not screen sides',()=>{
    assert.match(FORMATION_ORIENTATION_PROTOCOL,/standing behind the offensive line/i);
    assert.match(FORMATION_ORIENTATION_PROTOCOL,/Screen-left\/right/);
    assert.match(FORMATION_ORIENTATION_PROTOCOL,/UNKNOWN\/null/);
  });
  it('includes the shared protocol in all three independent prompts',()=>{
    for(const text of [tagger,verifier,qc])assert.match(text,/\$\{FORMATION_ORIENTATION_PROTOCOL\}/);
  });
  it('does not embed the same Trips Right numeric scenario as a Film Tagger schema example',()=>{
    const start=source.indexOf('"formationGeometry": {',source.indexOf('Return strictly JSON matching this schema.'));
    const end=source.indexOf('"backfield":',start);
    const block=source.slice(start,end);
    assert.match(block,/"eligibleLeft": null/);
    assert.match(block,/"eligibleRight": null/);
    assert.match(block,/"tripsSide": "UNKNOWN"/);
    assert.doesNotMatch(block,/"eligibleLeft": 1/);
  });
  it('uses a neutral QC formation recount template',()=>{
    const begin=source.indexOf('"formationRecount": {');
    const end=source.indexOf('"evidenceConflict":',begin);
    const block=source.slice(begin,end);
    assert.match(block,/"atSnapDistribution": "UNKNOWN"/);
    assert.match(block,/"tripsSide": "UNKNOWN"/);
    assert.match(block,/"eligibleLeft": null/);
  });
  it('removes the single-side film-tagger example used previously',()=>{
    assert.doesNotMatch(tagger,/1x3 Trips Right/i);
    assert.match(tagger,/numeric counts/);
  });
});
