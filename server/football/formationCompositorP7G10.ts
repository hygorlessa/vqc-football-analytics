/**
 * P7-G10.2: an additive compositional description of offensive formation surfaces.
 * Strictly offline. Keeps spatial distribution separate from playbook names.
 * No claim of legality, motion, player identity, or film accuracy.
 */
import {
  analyzeFormationObservation,
  lookupTerm,
  type ObservedFormation,
  type OffenseSide,
  type SpatialResult,
  type TermDomain,
  type TermSense
} from './formationOntologyV1';

export type SurfaceCertainty = 'OBSERVED' | 'PARTIAL' | 'UNKNOWN';
export type Spacing = 'WIDE' | 'NORMAL' | 'CONDENSED' | 'NASTY' | 'UNKNOWN';
export type BackfieldShape = 'UNDER_CENTER' | 'SHOTGUN' | 'PISTOL' | 'I' |
  'SPLIT_BACKS' | 'FULL_HOUSE' | 'EMPTY' | 'OTHER' | 'UNKNOWN';
export type Grouping = 'BUNCH' | 'STACK' | 'CLUSTER' | 'NONE' | 'UNKNOWN';

export interface OffensiveSurface {
  /** Verified number of receiving threats located on this offense-relative side. */
  receivingThreats: number | null;
  /** Tight ends attached to the line on this side, not inferred from player size. */
  attachedTE: number | null;
  /** Off-line wing/H threats on the side; identities may remain unknown. */
  wingThreats: number | null;
  /** Detached receiving threats. Distinct from wing/attached groups. */
  detachedThreats: number | null;
  grouping: Grouping;
  spacing: Spacing;
  certainty: SurfaceCertainty;
  evidenceFrameIndices: number[];
}

export interface FormationCompositionInput {
  observed: ObservedFormation;
  left: OffensiveSurface;
  right: OffensiveSurface;
  backfield: BackfieldShape;
  /** Personnel code is optional and must come from independently observed roles. */
  personnel: string | null;
  /** Optional literal name used by a named program. Never inferred from geometry. */
  claimedPlaybookName?: string | null;
  playbookScope?: string | null;
}

export interface FormationCompositionResult {
  spatial: SpatialResult;
  surfaceProfile: 'DOUBLE_TIGHT' | 'SINGLE_ATTACHED' | 'NO_ATTACHED' | 'UNKNOWN';
  left: OffensiveSurface;
  right: OffensiveSurface;
  backfield: BackfieldShape;
  personnel: string | null;
  /** Candidate nomenclature is never asserted from geometry alone. */
  termCandidates: TermSense[];
  resolvedPlaybookTerm: TermSense | null;
  issues: string[];
  status: 'CONSISTENT' | 'PARTIAL' | 'CONTESTED';
  legalEligibility: 'NOT_EVALUATED';
}

const validCount = (value: number | null): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 5;

function inspectSurface(surface: OffensiveSurface, expected: number | null, side: OffenseSide, issues: string[]): void {
  const sideLabel=side;
  if (surface.receivingThreats !== expected) issues.push(sideLabel + '_THREAT_COUNT_MISMATCH');
  for (const field of ['attachedTE', 'wingThreats', 'detachedThreats'] as const) {
    const n=surface[field];
    if (n !== null && !validCount(n)) issues.push(sideLabel+'_'+field+'_INVALID');
    if (validCount(n) && validCount(expected) && n > expected) issues.push(sideLabel+'_'+field+'_EXCEEDS_THREATS');
  }
  const {attachedTE, wingThreats, detachedThreats}=surface;
  if (validCount(attachedTE) && validCount(wingThreats) && validCount(detachedThreats) &&
      validCount(expected) && attachedTE + wingThreats + detachedThreats !== expected) {
    issues.push(sideLabel+'_SURFACE_ACCOUNTING_MISMATCH');
  }
  if (!Array.isArray(surface.evidenceFrameIndices) ||
      surface.evidenceFrameIndices.some(n=>!Number.isInteger(n)||n<0)) {
    issues.push(sideLabel+'_INVALID_EVIDENCE_FRAMES');
  }
  if (surface.certainty === 'OBSERVED' && surface.evidenceFrameIndices.length === 0) {
    issues.push(sideLabel+'_OBSERVED_WITHOUT_FRAMES');
  }
  if (surface.grouping === 'BUNCH' && validCount(expected) && expected < 3) {
    issues.push(sideLabel+'_BUNCH_NEEDS_THREE_THREATS');
  }
  if (surface.grouping === 'STACK' && validCount(expected) && expected < 2) {
    issues.push(sideLabel+'_STACK_NEEDS_TWO_THREATS');
  }
}

export function composeOffensiveFormation(input: FormationCompositionInput): FormationCompositionResult {
  const spatial=analyzeFormationObservation(input.observed);
  const issues=[...spatial.warnings];
  inspectSurface(input.left,input.observed.eligibleLeft,'LEFT',issues);
  inspectSurface(input.right,input.observed.eligibleRight,'RIGHT',issues);
  if(input.observed.emptyBackfield === true && input.backfield !== 'EMPTY' && input.backfield !== 'UNKNOWN') {
    issues.push('EMPTY_BACKFIELD_SHAPE_CONFLICT');
  }
  if(input.backfield === 'EMPTY' && input.observed.emptyBackfield === false) {
    issues.push('NONEMPTY_BACKFIELD_SHAPE_CONFLICT');
  }
  const leftTE=input.left.attachedTE, rightTE=input.right.attachedTE;
  const surfaceProfile=leftTE === null || rightTE === null ? 'UNKNOWN'
    : leftTE > 0 && rightTE > 0 ? 'DOUBLE_TIGHT'
    : leftTE > 0 || rightTE > 0 ? 'SINGLE_ATTACHED'
    : 'NO_ATTACHED';

  // Never auto-convert a visual geometry into a program-specific name.
  const candidateName=input.claimedPlaybookName?.trim();
  const senses=candidateName ? lookupTerm(candidateName,'FORMATION') : [];
  const acceptedScope=input.playbookScope?.trim();
  const scoped=acceptedScope ? senses.filter(s=>s.scope===acceptedScope && s.grade!=='UNVERIFIED') : [];
  const resolvedPlaybookTerm=scoped.length===1 ? scoped[0] : null;
  if(candidateName && senses.length===0) issues.push('UNKNOWN_PLAYBOOK_TERM');
  if(candidateName && senses.some(s=>s.grade==='UNVERIFIED')) issues.push('UNVERIFIED_PLAYBOOK_TERM');
  if(candidateName && !resolvedPlaybookTerm) issues.push('PLAYBOOK_TERM_NOT_PROVEN_FOR_SCOPE');

  // Spatial contradictions and surface contradictions should block confident approval.
  const contested=issues.some(w=>w.includes('MISMATCH')||w.includes('CONFLICT')||w.includes('EXCEEDS')||w.includes('INVALID')||w.includes('WITHOUT_FRAMES')||w.includes('NEEDS_THREE')||w.includes('NEEDS_TWO')||w==='MORE_THAN_FIVE_FORMATION_THREATS');
  const isPartial=spatial.status!=='SUPPORTED' ||
    input.left.certainty!=='OBSERVED' || input.right.certainty!=='OBSERVED' ||
    input.left.attachedTE === null || input.right.attachedTE === null ||
    input.left.wingThreats === null || input.right.wingThreats === null ||
    input.left.detachedThreats === null || input.right.detachedThreats === null ||
    Boolean(candidateName && !resolvedPlaybookTerm);

  return {
    spatial,surfaceProfile,left:input.left,right:input.right,
    backfield:input.backfield,personnel:input.personnel,
    termCandidates:senses,resolvedPlaybookTerm,issues,
    status:contested?'CONTESTED':isPartial?'PARTIAL':'CONSISTENT',
    legalEligibility:'NOT_EVALUATED'
  };
}

export function findTermSenses(name: string, domain?: TermDomain): TermSense[] {
  return lookupTerm(name,domain);
}
