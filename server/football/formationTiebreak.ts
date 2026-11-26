import type { FormationGeometry, FormationVerificationStatus } from '../types/football';
import { decideFormationVerification } from './formationRules';

export interface TiebreakThirdRead {
  geometry: FormationGeometry;
  modelStatus: FormationVerificationStatus;
}
export interface TiebreakOutcome {
  winner: 'VERIFIER' | 'TAGGER' | 'NONE';
  issues: string[];
}

/**
 * The Film Tagger and the independent verifier counted different formations. A third blind read breaks the tie: when it
 * agrees with one of them, that reading stands (two of three; an AI majority that a coach can still override). When it
 * agrees with neither, is not usable, or the call failed, nothing is decided and the disagreement stays with the coach.
 */
export function resolveFormationTiebreak(p: {
  tagger: FormationGeometry;
  verifier: FormationGeometry;
  third: TiebreakThirdRead | null;
  taggerLabel: string;
  verifierLabel: string;
  error?: string;
}): TiebreakOutcome {
  if (!p.third) {
    return { winner: 'NONE', issues: [`FORMATION_TIEBREAK_UNAVAILABLE: the third read did not run (${p.error || 'no result'}); the disagreement stays with the coach.`] };
  }
  const vsVerifier = decideFormationVerification({ verifierGeometry: p.third.geometry, taggerGeometry: p.verifier, modelStatus: p.third.modelStatus });
  const vsTagger = decideFormationVerification({ verifierGeometry: p.third.geometry, taggerGeometry: p.tagger, modelStatus: p.third.modelStatus });
  const agreesVerifier = vsVerifier.comparison.status === 'AGREE' && vsVerifier.status !== 'CONTESTED';
  const agreesTagger = vsTagger.comparison.status === 'AGREE' && vsTagger.status !== 'CONTESTED';
  const third = `"${vsVerifier.canonicalFormation}" (${vsVerifier.canonicalFamily})`;
  if (agreesVerifier && !agreesTagger) {
    return { winner: 'VERIFIER', issues: [`FORMATION_TIEBREAK: a third independent read counted ${third}, which agrees with the verifier ${p.verifierLabel} and not with the Film Tagger ${p.taggerLabel}; the verifier reading is applied (2 of 3). A coach can override it.`] };
  }
  if (agreesTagger && !agreesVerifier) {
    return { winner: 'TAGGER', issues: [`FORMATION_TIEBREAK: a third independent read counted ${third}, which agrees with the Film Tagger ${p.taggerLabel} and not with the verifier ${p.verifierLabel}; the Film Tagger reading stands (2 of 3). A coach can override it.`] };
  }
  return { winner: 'NONE', issues: [`FORMATION_TIEBREAK: a third independent read counted ${third} and agrees with neither side (or is not conclusive); three different readings, the coach decides.`] };
}
