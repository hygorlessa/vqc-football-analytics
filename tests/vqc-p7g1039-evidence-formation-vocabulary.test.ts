import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {describeScoutFormationP7G1039}
 from '../server/football/formationScoutVocabularyP7G1039';
import type {FormationCompositionInput,OffensiveSurface}
 from '../server/football/formationCompositorP7G10';

function surface(threats:number):OffensiveSurface{
 return {
  receivingThreats:threats,attachedTE:0,wingThreats:0,
  detachedThreats:threats,grouping:'NONE',spacing:'NORMAL',
  certainty:'OBSERVED',evidenceFrameIndices:[0]
 };
}
function scout(l:number|null,r:number|null,backfield:number|null,custom:Record<string,unknown>={}){
 return describeScoutFormationP7G1039({
  observed:{
   eligibleLeft:l,eligibleRight:r,backfieldEligibleCount:backfield,
   direction:'BOTTOM_TO_TOP',emptyBackfield:backfield===0,
   ...(custom.observed as Record<string,unknown>||{})
  },
  left:surface(l??0),right:surface(r??0),
  backfield:backfield===0?'EMPTY':'SHOTGUN',personnel:null,
  ...custom
 } as FormationCompositionInput);
}
describe('P7-G10.39 evidence-first compositional football vocabulary',()=>{
 it('covers trips, doubles, quads, 3x2 empty, 5x0 empty without collapsing labels',()=>{
  const fixtures=[
   {l:3,r:1,b:1,name:'TRIPS',dist:'3X1'},
   {l:1,r:3,b:1,name:'TRIPS',dist:'1X3'},
   {l:2,r:2,b:1,name:'DOUBLES_2X2',dist:'2X2'},
   {l:4,r:0,b:1,name:'QUADS',dist:'4X0'},
   {l:0,r:4,b:1,name:'QUADS',dist:'0X4'},
   {l:4,r:1,b:0,name:'QUADS',dist:'4X1'},
   {l:1,r:4,b:0,name:'QUADS',dist:'1X4'},
   {l:3,r:2,b:0,name:'THREE_BY_TWO',dist:'3X2'},
   {l:2,r:3,b:0,name:'THREE_BY_TWO',dist:'2X3'},
   {l:5,r:0,b:0,name:'FIVE_BY_ZERO',dist:'5X0'},
   {l:0,r:5,b:0,name:'FIVE_BY_ZERO',dist:'0X5'},
   {l:2,r:1,b:2,name:'TWO_BY_ONE',dist:'2X1'},
   {l:1,r:1,b:3,name:'ONE_BY_ONE',dist:'1X1'}
  ];
  for(const t of fixtures){
   const a=scout(t.l,t.r,t.b);
   assert.equal(a.geometryFamily,t.name,t.dist);
   assert.equal(a.distribution,t.dist);
   assert.equal(a.eligibleAccounting,'COMPLETE_FIVE',t.dist);
   assert.equal(a.status,'SUPPORTED_GEOMETRY_ONLY',t.dist);
   assert.equal(a.formationNameByPlaybook,'UNKNOWN');
   assert.equal(a.personnelCodeVerified,false);
   assert.equal(a.motionVerified,false);
  }
 });
 it('does not make a 3x2 EMPTY falsely into TRIPS',()=>{
  const x=scout(3,2,0);
  assert.equal(x.geometryFamily,'THREE_BY_TWO');
  assert.equal(x.backfield,'EMPTY');
  assert.equal(x.strengthSide,'OFFENSE_LEFT');
 });
 it('does not infer a named formation such as Trey or Deuce from geometry',()=>{
  const x=scout(3,1,1,{claimedPlaybookName:'Trey',
    playbookScope:'SCOUTING_ACADEMY'});
  assert.equal(x.formationNameByPlaybook,'UNKNOWN');
  assert.equal(x.personnelCodeVerified,false);
 });
 it('keeps BUNCH, STACK, WING, NASTY, condensed and attached surfaces separate',()=>{
  const x=scout(3,1,1,{
   left:{...surface(3),attachedTE:1,wingThreats:1,detachedThreats:1,
     grouping:'BUNCH',spacing:'CONDENSED'},
   right:{...surface(1),attachedTE:1,detachedThreats:0,
     grouping:'NONE',spacing:'NASTY'}
  });
  assert.equal(x.geometryFamily,'TRIPS');
  assert.ok(x.modifiers.includes('DOUBLE_TIGHT'));
  assert.ok(x.modifiers.includes('LEFT_BUNCH'));
  assert.ok(x.modifiers.includes('LEFT_WING'));
  assert.ok(x.modifiers.includes('LEFT_CONDENSED'));
  assert.ok(x.modifiers.includes('RIGHT_NASTY'));
 });
 it('does not promote visual modifiers without reviewed frames',()=>{
  const x=scout(3,1,1,{
   left:{...surface(3),grouping:'BUNCH',spacing:'CONDENSED',
     certainty:'PARTIAL',evidenceFrameIndices:[]}
  });
  assert.equal(x.status,'PARTIAL');
  assert.ok(!x.modifiers.includes('LEFT_BUNCH'));
  assert.ok(!x.modifiers.includes('LEFT_CONDENSED'));
 });
 it('keeps missing player census, unknown direction and illegal six threats distinct',()=>{
  const absent=scout(null,2,null);
  assert.equal(absent.status,'UNKNOWN');
  assert.equal(absent.strengthSide,'UNKNOWN');
  const incomplete=scout(2,1,1);
  assert.equal(incomplete.status,'PARTIAL');
  assert.equal(incomplete.eligibleAccounting,'INCOMPLETE');
  const unknownDirection=scout(1,3,1,{
    observed:{
     direction:'UNKNOWN',eligibleLeft:1,eligibleRight:3,
     backfieldEligibleCount:1,emptyBackfield:false
    }
  });
  assert.equal(unknownDirection.status,'PARTIAL');
  assert.equal(unknownDirection.strengthSide,'UNKNOWN');
  const conflict=scout(3,3,0);
  assert.equal(conflict.status,'CONTESTED');
  assert.equal(conflict.eligibleAccounting,'CONFLICT');
 });
 it('treats player motion and defensive coverage as unverified at all times',()=>{
  const a=scout(3,1,1);
  const b=scout(3,2,0);
  for(const x of [a,b]){
   assert.equal(x.motionVerified,false);
   assert.equal(x.coverageVerified,false);
   assert.equal(x.personnelCodeVerified,false);
  }
 });
});
