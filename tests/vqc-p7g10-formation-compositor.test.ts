import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {composeOffensiveFormation,type OffensiveSurface} from '../server/football/formationCompositorP7G10';

const surface=(n:number|null, a:number|null, w:number|null, d:number|null,
  overrides:Partial<OffensiveSurface>={}):OffensiveSurface=>({
  receivingThreats:n,attachedTE:a,wingThreats:w,detachedThreats:d,
  grouping:'NONE',spacing:'NORMAL',certainty:'OBSERVED',evidenceFrameIndices:[0],
  ...overrides
});
const observation=(l:number|null,r:number|null,backfield=1,extras:Record<string,unknown>={})=>({
 direction:'BOTTOM_TO_TOP' as const,eligibleLeft:l,eligibleRight:r,
 backfieldEligibleCount:backfield,emptyBackfield:false,...extras
});
const balanced=(extra:Record<string,unknown>={})=>composeOffensiveFormation({
 observed:observation(2,2),left:surface(2,1,0,1),right:surface(2,1,0,1),
 backfield:'SHOTGUN',personnel:null,...extra
});
describe('P7-G10.2 compositional offensive surfaces: synthetic-only',()=>{
 it('identifies double-tight without changing 2x2 numeric geometry',()=>{
  const x=balanced();assert.equal(x.status,'CONSISTENT');assert.equal(x.surfaceProfile,'DOUBLE_TIGHT');
  assert.equal(x.spatial.family,'BALANCED_2X2');assert.equal(x.resolvedPlaybookTerm,null);
 });
 it('does not mislabel 2x2 double tight as a specific Deuce system call',()=>{
  const x=balanced({claimedPlaybookName:'Deuce'});assert.equal(x.status,'PARTIAL');
  assert.equal(x.resolvedPlaybookTerm,null);assert.equal(x.termCandidates.length,2);
 });
 it('resolves only a specific documented playbook-sense when exact scope given',()=>{
  const x=balanced({claimedPlaybookName:'Deuce',playbookScope:'OHIO_STATE_PLAYBOOK_2021'});
  assert.equal(x.resolvedPlaybookTerm?.scope,'OHIO_STATE_PLAYBOOK_2021');
  assert.equal(x.legalEligibility,'NOT_EVALUATED');
 });
 it('never substitutes a blocking call for formation terminology',()=>{
  const x=balanced({claimedPlaybookName:'Trey',playbookScope:'COACHING_COMBINATION_CALL'});
  assert.equal(x.resolvedPlaybookTerm,null);
 });
 it('keeps Double Tie unverified',()=>{
  const x=balanced({claimedPlaybookName:'Double-Tie',playbookScope:'UNRESOLVED_REQUESTED_TERM'});
  assert.equal(x.resolvedPlaybookTerm,null);assert.equal(x.status,'PARTIAL');
  assert.ok(x.issues.includes('UNVERIFIED_PLAYBOOK_TERM'));
 });
 it('retains Trips Right, bunch, condensed as separate concurrent attributes',()=>{
  const x=composeOffensiveFormation({observed:observation(1,3),
   left:surface(1,0,0,1),
   right:surface(3,0,0,3,{grouping:'BUNCH',spacing:'CONDENSED'}),
   backfield:'SHOTGUN',personnel:'11'});
  assert.equal(x.status,'CONSISTENT');assert.equal(x.spatial.tripsSide,'RIGHT');
  assert.equal(x.right.grouping,'BUNCH');assert.equal(x.right.spacing,'CONDENSED');
 });
 it('rejects invalid bunch of two players',()=>{
  const x=balanced({right:surface(2,1,0,1,{grouping:'BUNCH'})});
  assert.equal(x.status,'CONTESTED');assert.ok(x.issues.includes('RIGHT_BUNCH_NEEDS_THREE_THREATS'));
 });
 it('rejects invalid surface arithmetic independently of family',()=>{
  const x=balanced({left:surface(2,2,0,1)});
  assert.equal(x.status,'CONTESTED');assert.ok(x.issues.includes('LEFT_SURFACE_ACCOUNTING_MISMATCH'));
 });
 it('does not invent missing tight-end counts',()=>{
  const x=balanced({left:surface(2,null,0,1,{certainty:'PARTIAL'})});
  assert.equal(x.surfaceProfile,'UNKNOWN');assert.equal(x.status,'PARTIAL');
 });
 it('keeps missing wing/detached components PARTIAL rather than certifying full structure',()=>{
  const x=balanced({left:surface(2,1,null,null)});
  assert.equal(x.status,'PARTIAL');
 });
 it('requires frame provenance for observed surfaces',()=>{
  const x=balanced({right:surface(2,1,0,1,{evidenceFrameIndices:[]})});
  assert.equal(x.status,'CONTESTED');assert.ok(x.issues.includes('RIGHT_OBSERVED_WITHOUT_FRAMES'));
 });
 it('rejects reversed numeric receiver counts',()=>{
  const x=balanced({left:surface(3,1,0,2)});
  assert.equal(x.status,'CONTESTED');assert.ok(x.issues.includes('LEFT_THREAT_COUNT_MISMATCH'));
 });
 it('does not treat backfield shape as personnel',()=>{
  const x=balanced({personnel:null,backfield:'PISTOL'});
  assert.equal(x.personnel,null);assert.equal(x.backfield,'PISTOL');
 });
 it('catches empty-backfield shape contradictions',()=>{
  const x=balanced({backfield:'EMPTY'});
  assert.equal(x.status,'CONTESTED');assert.ok(x.issues.includes('NONEMPTY_BACKFIELD_SHAPE_CONFLICT'));
 });
 it('retains separate partial classification for unknown offense direction',()=>{
  const x=balanced({observed:observation(2,2,1,{direction:'UNKNOWN'})});
  assert.equal(x.status,'PARTIAL');assert.equal(x.spatial.status,'PARTIAL');
 });
 it('never treats a term as legal-eligibility verification',()=>{
  const x=balanced({claimedPlaybookName:'Deuce',playbookScope:'BUTTE_COLLEGE_2022'});
  assert.equal(x.legalEligibility,'NOT_EVALUATED');
 });
});
