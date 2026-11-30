import { VQC_TACKLE11_REFERENCE } from './tackle11Reference';

/**
 * Paraphrased tactical reference from publicly accessible coaching material.
 * Names are source-specific examples; these are not observations from VQC film.
 * No playbook pages, diagrams or source text are bundled.
 */
export const PUBLIC_PLAYBOOK_REFERENCE_VERSION = 'VQC-PUBLIC-PLAYBOOKS-01';
export const PUBLIC_PLAYBOOK_SOURCES = [
  { id: 'USA_FIRSTDOWN_OFFENSE', title: 'USA Football / FirstDown PlayBook: Offense', url: 'https://assets.usafootball.com/documents/fdpb/FDPB-OFFENSE-PLAYBOOK_final.pdf', format: 'TACKLE_11_EXAMPLES', access: 'PUBLIC_REFERENCE', rights: 'Paraphrased facts only; no playbook media bundled.' },
  { id: 'USA_FIRSTDOWN_DEFENSE', title: 'USA Football / FirstDown PlayBook: Defense', url: 'https://assets.usafootball.com/documents/fdpb/FDPB-DEFENSE-PLAYBOOK_final.pdf', format: 'TACKLE_11_EXAMPLES', access: 'PUBLIC_REFERENCE', rights: 'Paraphrased facts only; no playbook media bundled.' },
  { id: 'USA_MOTION_CONCEPTS', title: 'USA Football: Multiple motions and concepts', url: 'https://blogs.usafootball.com/blog/7279/learn-how-nfl-offenses-use-multiple-motions-to-attack-defenses', format: 'TACKLE_11_ANALYSIS', access: 'PUBLIC_REFERENCE', rights: 'Paraphrased examples only; no diagrams or video bundled.' },
  { id: 'USA_MESH', title: 'USA Football: Mesh from North Central College', url: 'https://blogs.usafootball.com/blog/7735/play-of-the-day-mesh-from-north-central-college', format: 'TACKLE_11_ANALYSIS', access: 'PUBLIC_REFERENCE', rights: 'Paraphrased concepts only; no playbook media bundled.' },
  { id: 'USA_FLAG_5', title: 'USA Football: Flag Spread, Trips and Stack', url: 'https://assets.usafootball.com/documents/rookietackle/resources/ADM-Playbook-Flip-Charts-Flag-Spread-Trips-Stack_Flag.pdf', format: 'FLAG_5', access: 'PUBLIC_REFERENCE', rights: 'Format-specific terminology only; no playbook media bundled.' },
  { id: 'USA_ROOKIE_TACKLE', title: 'USA Football: Rookie Tackle Playbook', url: 'https://assets.usafootball.com/documents/rookietackle/resources/ADM-Playbook-Flip-Chart-Rookie.pdf', format: 'ROOKIE_TACKLE_6_8', access: 'PUBLIC_REFERENCE', rights: 'Format-specific terminology only; no playbook media bundled.' },
] as const;

export const VQC_PUBLIC_PLAYBOOK_REFERENCE = `
PUBLIC COACHING PLAYBOOK REFERENCE — CONTEXT, NOT CURRENT FILM

PRIORITY AND NAMING
- Use these as coaching vocabulary and counterexamples, not opponent tendencies, evidence of current alignment, player identity or the actual call. Current visual evidence and verified team taxonomy take precedence.
- Playbook names, position letters, numbering, strength and tags differ across systems. Preserve raw coach terminology and its source; do not assign a private play call from generic geometry.
- Separate personnel, offensive structure, receiver distribution, backfield, motion/shift, play concept, defensive personnel, front, pressure and coverage. Do not infer one from another.
- Formation and action are separate axes: a playbook can pair a formation with a run, a pass or a play-action variant. A still frame cannot establish the play design.

ADDITIONAL OFFENSIVE STRUCTURES
- POWER I: the cited tackle playbook illustrates a tight multi-back structure with several backs in the backfield, and presents both runs and a pass off a related fake. Identify actual QB/back alignments and player count before using this source-specific name. Do not equate all heavy groupings with Power I. [USA_FIRSTDOWN_OFFENSE]
- DOUBLE WING: the cited tackle example uses wings on opposite sides with a compressed surface and sweep variation. Identify both wing alignments and the full surface before using this label; two closely spaced players alone do not prove it. [USA_FIRSTDOWN_OFFENSE]
- UNBALANCED / TACKLE-OVER: identify the actual offensive-line surface and unusual placement; distinguish from simply more receivers on one side. If line roles, eligibility or the center are uncertain, use UNKNOWN or a broad visual description. [USA_MOTION_CONCEPTS]
- Record the alignment at the snap separately from prior formations. A motion across the formation may change the eligible distribution; require chronological evidence for the same player and human review where required. Do not label a fly/jet sweep merely from motion; handoff/ball-carrier evidence and the actual action are necessary. [USA_MOTION_CONCEPTS]

DEFENSIVE STRUCTURES AND ACTIONS
- The 5-3 examples have five down linemen, three linebackers and three defensive backs; the source includes Bear, Under, Pinch and Mash examples. 5-3 denotes the cited personnel/front family; the specific surface and post-snap behavior are separate observations. [USA_FIRSTDOWN_DEFENSE]
- The source also illustrates a 4-4 front against a heavy surface. Count roles from evidence and keep 4-4, 4-2-5, 5-3, and 3-5-3 distinct. Alignment at the snap alone does not prove each athlete's role or a particular coverage. [USA_FIRSTDOWN_DEFENSE]
- BEAR requires evidence of the interior covered surface; UNDER requires an identifiable strength convention and technique evidence. PINCH and MASH in the cited examples describe movement/pressure variants; do not infer them from a static picture. Names and assignments vary by team. [USA_FIRSTDOWN_DEFENSE]

PLAY-CONCEPT EVIDENCE
- The cited mesh example combines intersecting shallow routes with complementary routes; identify enough actual trajectories rather than inferring mesh from one crosser. The exact routes, depths and reads vary by installation. [USA_MESH]
- Outside-zone action, an RB screen, fly sweep, misdirection toss, and spot/slant/flat appear as distinct plays in the same motion-oriented coaching article. Shared initial motion does not establish the eventual concept. Require post-snap player, ball and blocking evidence as appropriate; return UNKNOWN when occluded. [USA_MOTION_CONCEPTS]
- A particular playbook's Power I blast, sweep or play-action pass is an example, not a guaranteed call for every Power I alignment. Distinguish observed player paths from blocking assignments and intent. [USA_FIRSTDOWN_OFFENSE]

FORMAT BOUNDARY
- USA Football flag five-player examples and Rookie Tackle six/eight-player examples are format-specific. Do not treat their line counts, eligibility or definitions as 11-player tackle defaults. Their terminology is context only, not labeled opponent footage. [USA_FLAG_5, USA_ROOKIE_TACKLE]

${VQC_TACKLE11_REFERENCE}
`;
