/**
 * P7-G10.3 - versioned additive instructions for VQC's existing formation agents.
 * Uses the ontology's TERM senses as optional vocabulary, NEVER as video evidence.
 * Does not read media, labels, benchmark artefacts, private coach references, or HOLDOUT.
 */
import { FORMATION_TERM_SENSES } from '../football/formationOntologyV1';

export const FORMATION_ONTOLOGY_PROTOCOL_VERSION = 'VQC-P7G10.3-ONTOLOGY-PROMPT-01';

// Program-specific and generic terms are vocabulary, not a closed classification menu.
const formationVocabulary = [...new Set(FORMATION_TERM_SENSES
  .filter(sense => sense.domain === 'FORMATION' && sense.grade !== 'UNVERIFIED')
  .map(sense => sense.term))].sort().join(', ');

export const FORMATION_ONTOLOGY_PROTOCOL = `ADDITIVE OFFENSIVE FORMATION ONTOLOGY (${FORMATION_ONTOLOGY_PROTOCOL_VERSION})
This layer supplements existing numeric AT-SNAP formation rules and the existing output JSON schema.
Do not treat any catalog definition, source, example, coaching term or prior coach annotation as an observation in the current video. Never read or infer GOLD/HOLDOUT references.

FIRST: independently establish the offense, the Center/ball axis and the offensive direction, including endzone views (bottom-to-top or top-to-bottom). OFFENSE-LEFT/RIGHT means the left/right hand of a player on offense facing the defense; never silently substitute screen sides. If the direction cannot be established, left/right stays UNKNOWN.

SECOND: count visible receiving threats to offense-left and offense-right AT SNAP, then backfield eligibles separately. Document attached eligible surfaces, wing/H alignments, detached threats and their evidence frames when possible. Do NOT conflate a legal eligible receiver, an offensive position label (TE/WR/RB), and visual proximity to the line; legal eligibility cannot be certified from spacing alone.

THIRD: store legacy numeric family in the fields expected by the current schema: 3X1/1X3 maps to TRIPS, 2X2 maps to the legacy DOUBLES / 2x2 family. These values describe spatial distribution; they DO NOT establish the team's unique playbook call. A 2X2 layout can also have two attached TEs ('Double Tight'), attached wings, condensed splits or other structures. A 3X1 can simultaneously present BUNCH, STACK or CONDENSED. Keep such modifiers in existing geometry presentation/notes, current-run observations and explanations only when visible; do not create unsupported JSON keys.

FOURTH: when a precise playbook formation name is considered (Trey, Trio, Deuce, Y-Off, Double Tight and others), first verify the player/surface composition and name's specific PLAYBOOK SCOPE. Distinct playbooks may use the same term differently. "Trey" and "Deuce" can also be OFFENSIVE-LINE BLOCKING calls; their presence in a blocking discussion is not evidence of formation. If scope is missing, keep the specific name UNKNOWN; use evidence-backed structural descriptors instead. Do not equate "Double-Tie" with "Double Tight": Double-Tie is currently UNVERIFIED.

KNOWN REFERENCE VOCABULARY (NOT EXHAUSTIVE, NOT A WHITELIST): ${formationVocabulary}.
Do not force the observed play into this vocabulary. Other documented terms may be valid if independently supported. No new formation name may override an observed count, alignment, video provenance or the existing schema. An ambiguous or unsupported claim must be marked UNKNOWN, CONTESTED, or explained as a limitation rather than receiving HIGH/CONFIRMED confidence.

TIME: formation at confirmed T=0 remains primary. Never infer motion/shift merely to reconcile incompatible labels; temporal evidence requires tracking the same athlete in independent chronological frames.
`;
