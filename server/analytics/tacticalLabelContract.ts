/**
 * Cross-field contract for human and model football labels.
 *
 * UNKNOWN means the dimension applies but cannot be resolved. null/undefined
 * means it was not provided (or is not applicable). This validator is pure:
 * callers must preserve the submitted labels and surface issues for review.
 */
export type TacticalPlayTypeLabel =
  | 'RUN'
  | 'PASS'
  | 'RPO'
  | 'SCREEN'
  | 'SPECIAL_TEAMS'
  | 'UNKNOWN';

export interface TacticalLabelSet {
  playType?: TacticalPlayTypeLabel | null;
  runConcept?: string | null;
  passConcept?: string | null;
}

export type TacticalLabelIssueCode =
  | 'RUN_WITH_PASS_CONCEPT'
  | 'PASS_WITH_RUN_CONCEPT'
  | 'SPECIAL_TEAMS_WITH_OFFENSIVE_CONCEPT'
  | 'UNKNOWN_PLAY_TYPE_WITH_SPECIFIC_CONCEPT'
  | 'INVALID_PLAY_TYPE';

export interface TacticalLabelIssue {
  code: TacticalLabelIssueCode;
  field: keyof TacticalLabelSet;
  message: string;
}

const SPECIFIC_RUN_CONCEPTS = new Set([
  'INSIDE ZONE', 'OUTSIDE / WIDE ZONE', 'DUO', 'POWER', 'COUNTER',
  'PIN & PULL', 'ZONE READ', 'DRAW', 'OTHER'
]);

const SPECIFIC_PASS_CONCEPTS = new Set([
  'MESH', 'DAGGER', 'SMASH', 'FLOOD / SAIL', 'Y-CROSS', 'SPACING',
  'DRIVE', 'MILLS', 'VERTICALS', 'STICK', 'SNAG', 'LEVELS', 'SHALLOW',
  'SPOT', 'CURL-FLAT', 'OTHER'
]);

function isSpecific(value: string | null | undefined, allowed: Set<string>): boolean {
  return typeof value === 'string' && allowed.has(value.trim().toUpperCase());
}

export function validateTacticalLabelContract(labels: TacticalLabelSet): TacticalLabelIssue[] {
  const issues: TacticalLabelIssue[] = [];
  const playType = labels.playType ?? null;
  const hasRun = isSpecific(labels.runConcept, SPECIFIC_RUN_CONCEPTS);
  const hasPass = isSpecific(labels.passConcept, SPECIFIC_PASS_CONCEPTS);

  if (playType !== null && !['RUN', 'PASS', 'RPO', 'SCREEN', 'SPECIAL_TEAMS', 'UNKNOWN'].includes(playType)) {
    issues.push({ code: 'INVALID_PLAY_TYPE', field: 'playType', message: `Unsupported playType: ${String(playType)}` });
    return issues;
  }

  // Legacy label sets without a playType remain valid and are not guessed.
  if (playType === null || playType === 'RPO') return issues;

  if (playType === 'RUN' && hasPass) {
    issues.push({ code: 'RUN_WITH_PASS_CONCEPT', field: 'passConcept', message: 'A RUN label cannot carry a specific pass concept.' });
  }
  if ((playType === 'PASS' || playType === 'SCREEN') && hasRun) {
    issues.push({ code: 'PASS_WITH_RUN_CONCEPT', field: 'runConcept', message: `${playType} cannot carry a specific run concept.` });
  }
  if (playType === 'SPECIAL_TEAMS' && (hasRun || hasPass)) {
    issues.push({
      code: 'SPECIAL_TEAMS_WITH_OFFENSIVE_CONCEPT',
      field: hasRun ? 'runConcept' : 'passConcept',
      message: 'SPECIAL_TEAMS cannot carry an offensive run or pass concept.'
    });
  }
  if (playType === 'UNKNOWN' && (hasRun || hasPass)) {
    issues.push({
      code: 'UNKNOWN_PLAY_TYPE_WITH_SPECIFIC_CONCEPT',
      field: hasRun ? 'runConcept' : 'passConcept',
      message: 'A specific run/pass concept requires an identified play type; review the play type label.'
    });
  }

  return issues;
}
