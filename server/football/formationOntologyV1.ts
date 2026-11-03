/**
 * VQC P7-G10: additive, OFFLINE, evidence-first formation ontology pilot.
 * Does NOT replace formationRules.ts, production schemas or frozen benchmarks.
 * No remote calls, imports, I/O, model inference or automatic GOLD access.
 */
export type OffenseDirection = 'BOTTOM_TO_TOP' | 'TOP_TO_BOTTOM' | 'LEFT_TO_RIGHT' | 'RIGHT_TO_LEFT' | 'UNKNOWN';
export type OffenseSide = 'LEFT' | 'RIGHT' | 'NONE' | 'UNKNOWN';
export type SpatialFamily = 'TRIPS' | 'BALANCED_2X2' | 'EMPTY' | 'QUADS' | 'TWO_BY_ONE' | 'ONE_BY_ONE' | 'OTHER_DISTRIBUTION' | 'UNKNOWN';
export type FeatureTag = 'BUNCH' | 'STACK' | 'CONDENSED' | 'TIGHT' | 'NUB' | 'WING' | 'Y_OFF' | 'DOUBLE_TIGHT' | 'UNBALANCED' | 'UNKNOWN';
export type TermDomain = 'FORMATION' | 'BLOCKING';
export type SourceGrade = 'PROGRAM_SPECIFIC' | 'GLOSSARY' | 'UNVERIFIED';

export interface TermSense {
  id: string;
  term: string;
  domain: TermDomain;
  scope: string;
  grade: SourceGrade;
  description: string;
  sourceUrl: string | null;
  geometryHint?: string;
}

/** A term can have multiple distinct senses. No sense becomes a global truth. */
export const FORMATION_TERM_SENSES: ReadonlyArray<Readonly<TermSense>> = [
  {id:'trips-generic-01',term:'Trips',domain:'FORMATION',scope:'SCOUTING_ACADEMY',grade:'GLOSSARY',description:'Three eligible receiving threats aligned to one side; not necessarily three WRs.',geometryHint:'3X1 or 1X3 with one other split threat',sourceUrl:'https://scoutingacademy.com/itp-glossary-trips/'},
  {id:'bunch-generic-01',term:'Bunch',domain:'FORMATION',scope:'SCOUTING_ACADEMY',grade:'GLOSSARY',description:'Tight cluster; modifier of alignment, distinct from numeric Trips.',sourceUrl:'https://scoutingacademy.com/itp-glossary-trips/'},
  {id:'trey-generic-01',term:'Trey',domain:'FORMATION',scope:'SCOUTING_ACADEMY',grade:'GLOSSARY',description:'Playbook-dependent designation for certain TE/WR combinations on the multi-threat side; not inferred from 3x1 alone.',sourceUrl:'https://scoutingacademy.com/itp-glossary-trips/'},
  {id:'trio-generic-01',term:'Trio',domain:'FORMATION',scope:'SCOUTING_ACADEMY',grade:'GLOSSARY',description:'Playbook-dependent designation for certain TE/WR combinations; must identify a specified system.',sourceUrl:'https://scoutingacademy.com/itp-glossary-trips/'},
  {id:'deuce-osu-2021',term:'Deuce',domain:'FORMATION',scope:'OHIO_STATE_PLAYBOOK_2021',grade:'PROGRAM_SPECIFIC',description:'Ohio State system: 2x2 one-back alignment; right/left calls reference TE-side formation strength.',geometryHint:'2X2',sourceUrl:'https://www.elevenwarriors.com/ohio-state-football/film-study/2021/03/121508/film-study-a-quick-primer-on-all-the-different-terms-and-phrases-that-make-up-ohio-states-playbook'},
  {id:'deuce-butte-2022',term:'Deuce',domain:'FORMATION',scope:'BUTTE_COLLEGE_2022',grade:'PROGRAM_SPECIFIC',description:'Butte College system: 2x2 grouping deployed from 12 and 21 personnel.',geometryHint:'2X2',sourceUrl:'https://www.xandolabs.com/the-lab/offense/run-game/gap-run-concepts/the-12-personnel-gap-scheme-and-complementary-rpo-package/'},
  {id:'deuce-combo-block',term:'Deuce',domain:'BLOCKING',scope:'COACHING_COMBINATION_CALL',grade:'GLOSSARY',description:'Offensive-line Guard/Tackle combination-block call; not a formation.',sourceUrl:'https://footballtoolbox.net/the-running-game-fold-schemes'},
  {id:'trey-combo-block',term:'Trey',domain:'BLOCKING',scope:'COACHING_COMBINATION_CALL',grade:'GLOSSARY',description:'Offensive-line Tackle/Tight End combination-block call; not a formation.',sourceUrl:'https://footballtoolbox.net/the-running-game-fold-schemes'},
  {id:'ace-combo-block',term:'Ace',domain:'BLOCKING',scope:'COACHING_COMBINATION_CALL',grade:'GLOSSARY',description:'Offensive-line Center/Guard combination-block call.',sourceUrl:'https://footballtoolbox.net/the-running-game-fold-schemes'},
  {id:'doubles-generic',term:'Doubles',domain:'FORMATION',scope:'COMMON_2X2_USAGE',grade:'GLOSSARY',description:'Common shorthand for 2x2 receiving distribution; does not uniquely identify attached TEs, width or personnel.',geometryHint:'2X2',sourceUrl:'https://thelatethirds.com/football-room/understanding-football-speech/'},
  {id:'double-tight-descriptor',term:'Double Tight',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'Two attached tight-end surfaces, typically one on each side. Backfield, WR splits and personnel need separate observation.',sourceUrl:'https://bucsreport.com/2020/07/23/understanding-the-12-personnel-offense/'},
  {id:'double-tie-unverified',term:'Double-Tie',domain:'FORMATION',scope:'UNRESOLVED_REQUESTED_TERM',grade:'UNVERIFIED',description:'Requested local/playbook term. No verified offensive-formation definition; never auto-normalize to Double Tight.',sourceUrl:null},
  {id:'y-off-descriptor',term:'Y-Off',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'Y-type TE detached from an attached inline surface; precise landmarks vary by playbook.',sourceUrl:'https://www.elevenwarriors.com/ohio-state-football/film-study/2021/03/121508/film-study-a-quick-primer-on-all-the-different-terms-and-phrases-that-make-up-ohio-states-playbook'},
  {id:'ace-12p-balanced',term:'Ace',domain:'FORMATION',scope:'COMMON_12P_USAGE',grade:'GLOSSARY',description:'12 personnel balanced set with 1 TE attached to each tackle and 1 wideout split on each side.',geometryHint:'2X2',sourceUrl:'https://bucsreport.com/2020/07/23/understanding-the-12-personnel-offense/'},
  {id:'slot-pro-twins',term:'Slot',domain:'FORMATION',scope:'COMMON_PRO_USAGE',grade:'GLOSSARY',description:'Tight End attached to one side with single X receiver; two wide receivers (slot + flanker) aligned to opposite side.',geometryHint:'2X2',sourceUrl:'https://thelatethirds.com/football-room/understanding-football-speech/'},
  {id:'wing-2x2-descriptor',term:'Wing 2x2',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'TE attached with an H-back wing on one side, 2 wide receivers opposite.',geometryHint:'2X2',sourceUrl:null},
  {id:'condensed-2x2-descriptor',term:'Condensed 2x2',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'2x2 alignment where all 4 receivers have reduced splits inside the numbers.',geometryHint:'2X2',sourceUrl:null},
  {id:'stack-2x2-descriptor',term:'Stack 2x2',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'Stacked receiver pairs on both sides of the formation.',geometryHint:'2X2',sourceUrl:null},
  {id:'wing-trips-descriptor',term:'Wing Trips',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'3 receivers to the strength side including an attached TE and a flexed wing/H-back.',geometryHint:'3X1',sourceUrl:null},
  {id:'snag-stack-trips',term:'Snag Stack',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'Trips stack variant with vertical alignment designed for snag route concepts.',geometryHint:'3X1',sourceUrl:null},
  {id:'empty-quads-descriptor',term:'Empty Quads',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'5 eligible receivers with 4 overloaded to one side and 1 solo on the opposite boundary, 0 backs in backfield.',geometryHint:'4X1',sourceUrl:null},
  {id:'empty-3x2-descriptor',term:'Empty 3x2',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'5 eligible receivers split 3 to one side and 2 to the other, 0 backs in backfield.',geometryHint:'3X2',sourceUrl:null},
  {id:'empty-wing-descriptor',term:'Empty Wing',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'5-wide distribution featuring one or two tight ends flexed as wings or slots.',geometryHint:'3X2 or 4X1',sourceUrl:null},
  {id:'iform-pro-usage',term:'I-Form Pro',domain:'FORMATION',scope:'COMMON_PRO_USAGE',grade:'GLOSSARY',description:'Quarterback under center with fullback and tailback in vertical tandem; 21 personnel with attached TE and 2 wideouts.',geometryHint:'2X1 or 2X2 with 2 backs',sourceUrl:null},
  {id:'offset-i-usage',term:'Offset I',domain:'FORMATION',scope:'COMMON_PRO_USAGE',grade:'GLOSSARY',description:'I-formation backfield with fullback offset laterally toward or away from the call side.',geometryHint:'2 backs',sourceUrl:null},
  {id:'iform-twins-usage',term:'I-Twins',domain:'FORMATION',scope:'COMMON_PRO_USAGE',grade:'GLOSSARY',description:'I-formation backfield with 2 wide receivers split to the same side.',geometryHint:'2 backs',sourceUrl:null},
  {id:'split-backs-pro-set',term:'Split Backs',domain:'FORMATION',scope:'COMMON_PRO_USAGE',grade:'GLOSSARY',description:'Two running backs aligned side-by-side behind the quarterback.',geometryHint:'2 backs',sourceUrl:null},
  {id:'pistol-diamond-usage',term:'Pistol Diamond',domain:'FORMATION',scope:'COLLEGE_SPREAD_USAGE',grade:'GLOSSARY',description:'Pistol QB at 3.5 yards depth with tailback directly behind and 2 offset fullbacks/wings flanking the QB.',geometryHint:'3 backs/wings',sourceUrl:null},
  {id:'pistol-wing-t-usage',term:'Pistol Wing-T',domain:'FORMATION',scope:'STRUCTURAL_DESCRIPTOR',grade:'GLOSSARY',description:'Pistol QB with 1 back in tandem and 2 wingbacks snug behind tackles.',geometryHint:'1 back + 2 wings',sourceUrl:null},
  {id:'shotgun-dual-back',term:'Shotgun Dual Back',domain:'FORMATION',scope:'SPREAD_USAGE',grade:'GLOSSARY',description:'Shotgun quarterback flanked by two running backs.',geometryHint:'2 backs',sourceUrl:null},
  {id:'jumbo-heavy-usage',term:'Jumbo',domain:'FORMATION',scope:'HEAVY_USAGE',grade:'GLOSSARY',description:'Power heavy set with multiple tight ends and fullbacks for short yardage / goal line.',geometryHint:'Heavy',sourceUrl:null},
  {id:'tackle-over-unbalanced',term:'Tackle Over',domain:'FORMATION',scope:'UNBALANCED_SURFACE',grade:'GLOSSARY',description:'Offensive tackle aligned on opposite side of center creating an unbalanced blocking line.',geometryHint:'Unbalanced',sourceUrl:null}
];

export interface ObservedFormation {
  direction: OffenseDirection;
  eligibleLeft: number | null;
  eligibleRight: number | null;
  backfieldEligibleCount: number | null;
  reportedDistribution?: string | null;
  emptyBackfield?: boolean | null;
  features?: FeatureTag[];
  filmEvidenceId?: string | null;
}
export interface SpatialResult {
  status: 'SUPPORTED' | 'PARTIAL' | 'CONFLICT' | 'UNKNOWN';
  family: SpatialFamily;
  distribution: string;
  tripsSide: OffenseSide;
  features: FeatureTag[];
  warnings: string[];
  /** Always UNKNOWN for playbook-specific formations without verified system context. */
  specificPlaybookName: 'UNKNOWN';
}

export function offenseSideOnScreen(direction: OffenseDirection): {left: 'SCREEN_LEFT'|'SCREEN_RIGHT'|'SCREEN_TOP'|'SCREEN_BOTTOM'|'UNKNOWN';right: 'SCREEN_LEFT'|'SCREEN_RIGHT'|'SCREEN_TOP'|'SCREEN_BOTTOM'|'UNKNOWN'} {
  switch(direction) {
    case 'BOTTOM_TO_TOP': return {left:'SCREEN_LEFT',right:'SCREEN_RIGHT'};
    case 'TOP_TO_BOTTOM': return {left:'SCREEN_RIGHT',right:'SCREEN_LEFT'};
    case 'LEFT_TO_RIGHT': return {left:'SCREEN_TOP',right:'SCREEN_BOTTOM'};
    case 'RIGHT_TO_LEFT': return {left:'SCREEN_BOTTOM',right:'SCREEN_TOP'};
    default: return {left:'UNKNOWN',right:'UNKNOWN'};
  }
}

export function lookupTerm(term: string, domain?: TermDomain): TermSense[] {
  const normalized = term.toLocaleUpperCase('en-US').replace(/[\s_-]+/g,' ').trim();
  return FORMATION_TERM_SENSES.filter(row => row.term.toLocaleUpperCase('en-US').replace(/[\s_-]+/g,' ').trim() === normalized && (domain === undefined || row.domain === domain));
}

export function analyzeFormationObservation(input: ObservedFormation): SpatialResult {
  const warnings: string[] = [];
  const features = [...new Set((input.features ?? []).filter(v=>v!=='UNKNOWN'))];
  const valid = (x: number | null): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 5;
  if (!valid(input.eligibleLeft) || !valid(input.eligibleRight)) return {status:'UNKNOWN',family:'UNKNOWN',distribution:'UNKNOWN',tripsSide:'UNKNOWN',features,warnings:['ELIGIBLE_COUNTS_NOT_CONFIRMED'],specificPlaybookName:'UNKNOWN'};
  const l=input.eligibleLeft, r=input.eligibleRight, sum=l+r;
  if(sum > 5) warnings.push('MORE_THAN_FIVE_FORMATION_THREATS');
  if(input.backfieldEligibleCount !== null && !valid(input.backfieldEligibleCount)) warnings.push('INVALID_BACKFIELD_COUNT');
  if(valid(input.backfieldEligibleCount) && sum + input.backfieldEligibleCount !== 5) warnings.push('FIVE_ELIGIBLE_ACCOUNTING_INCOMPLETE_OR_CONFLICT');
  const distribution=`${l}X${r}`;
  const reported = input.reportedDistribution?.trim().toUpperCase().replace(/\s+/g,'');
  if(reported && reported !== 'UNKNOWN' && reported !== distribution) warnings.push('REPORTED_DISTRIBUTION_MISMATCH');
  if(input.emptyBackfield === true && input.backfieldEligibleCount !== 0) warnings.push('EMPTY_BACKFIELD_COUNT_CONFLICT');
  if(input.emptyBackfield === false && input.backfieldEligibleCount === 0) warnings.push('NONEMPTY_BACKFIELD_COUNT_CONFLICT');
  if(input.direction === 'UNKNOWN') warnings.push('OFFENSE_DIRECTION_UNRESOLVED');
  let family:SpatialFamily='OTHER_DISTRIBUTION';
  let tripsSide:OffenseSide='NONE';
  if (l===3 && r===1) {family='TRIPS';tripsSide='LEFT'}
  else if (l===1 && r===3) {family='TRIPS';tripsSide='RIGHT'}
  else if (l===2 && r===2) family='BALANCED_2X2';
  else if ((l===4 && r===1)||(l===1 && r===4)||(l===4 && r===0)||(l===0 && r===4)) family='QUADS';
  else if ((l===2 && r===1)||(l===1 && r===2)) family='TWO_BY_ONE';
  else if(l===1 && r===1) family='ONE_BY_ONE';
  if(input.emptyBackfield === true && sum===5) family='EMPTY';
  const hardConflict=warnings.some(w=>w!=='OFFENSE_DIRECTION_UNRESOLVED' && w!=='FIVE_ELIGIBLE_ACCOUNTING_INCOMPLETE_OR_CONFLICT');
  return {status:hardConflict?'CONFLICT':warnings.length?'PARTIAL':'SUPPORTED',family,distribution,tripsSide:input.direction==='UNKNOWN'?'UNKNOWN':tripsSide,features,warnings,specificPlaybookName:'UNKNOWN'};
}
