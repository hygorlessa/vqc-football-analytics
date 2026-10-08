/**
 * VQC 7.2.0 — External Football Curriculum
 *
 * This module distills football-relevant supervision signals and methodology from
 * external public/research datasets. It does NOT bundle raw third-party media or
 * restricted datasets. External sources are curriculum priors and benchmark
 * references only; current VQC film evidence always outranks them.
 */

export type ExternalCurriculumSource = {
  id: string;
  name: string;
  purpose: string;
  bestFor: string[];
  notFor: string[];
  access: string;
  licenseOrTerms: string;
  reliability: 'HIGH' | 'MEDIUM' | 'LOW';
  productionPolicy: 'PROMPT_DISTILLATION_OK' | 'OFFLINE_BENCHMARK_ONLY' | 'METADATA_ONLY';
  keySignals: string[];
};

export const EXTERNAL_CURRICULUM_VERSION = 'VQC-7.2.0-EXTERNAL-CURRICULUM';

export const EXTERNAL_SOURCE_REGISTRY: ExternalCurriculumSource[] = [
  {
    id: 'NFL_BDB_2025',
    name: 'NFL Big Data Bowl 2025',
    purpose: 'Pre-snap geometry, player tracking, situation, run/coverage supervision and pressure context.',
    bestFor: [
      'receiver distribution',
      'pre-snap formation geometry',
      'player spatial relationships',
      'motion/tracking trajectories',
      'run concept supervision',
      'man/zone and coverage-family supervision',
      'dropback/play-action context',
      'pressure/initial-rusher context',
      'situation-conditioned scouting features',
    ],
    notFor: [
      'copying NFL/PFF labels onto unrelated film without visual proof',
      'treating offenseFormation text as more authoritative than visible receiverAlignment geometry',
    ],
    access: 'Kaggle competition dataset; user must accept competition rules.',
    licenseOrTerms: 'Subject to NFL Big Data Bowl competition rules; raw data is not redistributed by VQC.',
    reliability: 'HIGH',
    productionPolicy: 'PROMPT_DISTILLATION_OK',
    keySignals: [
      'offenseFormation', 'receiverAlignment', 'playClockAtSnap', 'playAction', 'dropbackType',
      'rushLocationType', 'isDropback', 'pff_runConceptPrimary', 'pff_runConceptSecondary',
      'pff_runPassOption', 'pff_passCoverage', 'pff_manZone', 'frameType', 'x', 'y', 's', 'a',
      'o', 'dir', 'event', 'wasInitialPassRusher', 'causedPressure', 'down', 'yardsToGo',
      'yardlineNumber', 'absoluteYardlineNumber', 'gameClock', 'yardsGained', 'expectedPointsAdded',
    ],
  },
  {
    id: 'FOOTBALL_PLAYER_TRACKING',
    name: 'Football Player Tracking Dataset (Trevor Fiez / Oregon State annotations)',
    purpose: 'Coaches-view player detection, player-counting and multi-frame player tracking robustness.',
    bestFor: [
      'player detection',
      'tracking identities across frames',
      'formation census support',
      'occlusion recovery',
      'coach-view visual domain adaptation',
      'background-vs-player discrimination',
    ],
    notFor: [
      'coverage labels',
      'run-concept labels',
      'formation-family labels unless separately derived from visible geometry',
      'automatic download of NFL footage',
    ],
    access: 'Annotation repository is public; original raw imagery is not included. Historic instructions reference nflvid and specific 2014 NFL games.',
    licenseOrTerms: 'Use repository annotations according to repository terms; footage rights/availability must be handled separately.',
    reliability: 'HIGH',
    productionPolicy: 'METADATA_ONLY',
    keySignals: [
      'player_annotations', 'background_annotations', 'player_tracks', 'oregon_state_players',
      'coaches viewpoint', 'multi-frame identity', 'bounding regions',
    ],
  },
  {
    id: 'MUVY',
    name: 'MUVY — Multi-view User-generated Sports Video Dataset',
    purpose: 'Camera/viewpoint robustness, object grounding and multi-view consistency under imperfect real-world video.',
    bestFor: [
      'viewpoint awareness',
      'camera shake robustness',
      'motion blur robustness',
      'occlusion handling',
      'player/ball detection',
      'multi-view consistency checks',
      'referee/player/ball visual separation',
    ],
    notFor: [
      'fine-grained American-football scheme labels unless independently annotated',
      'coverage/run-concept supervision',
    ],
    access: 'Open research dataset; original data available from Zenodo. 2026 data article describes 141 recordings / 31 events / seven sports and frame-level annotations.',
    licenseOrTerms: 'Open/Creative-Commons research source; VQC does not bundle the media.',
    reliability: 'HIGH',
    productionPolicy: 'PROMPT_DISTILLATION_OK',
    keySignals: [
      'camera viewpoint labels', 'players', 'referees', 'goalkeepers', 'sports ball',
      'frame-level boxes', 'event grouping', 'multi-camera relationship', 'extracted frames',
    ],
  },
  {
    id: 'VIDEONET',
    name: 'VideoNet — Domain-Specific Action Recognition with VLMs',
    purpose: 'Fine-grained action recognition methodology, positive/negative video examples, and few-shot video in-context learning.',
    bestFor: [
      'action recognition',
      'hard-negative discrimination',
      'few-shot visual comparison',
      'football action vocabulary',
      'benchmarking whether the model sees the action rather than guessing from context',
    ],
    notFor: [
      'formation geometry',
      'coverage labels unless the action label explicitly supports them',
      'commercial embedding of gated benchmark media',
    ],
    access: 'Gated Hugging Face dataset. Public GitHub benchmark JSONL; media/training data require accepting dataset terms.',
    licenseOrTerms: 'Research/educational-use terms and copyright compliance apply to benchmark media; VQC does not redistribute media.',
    reliability: 'MEDIUM',
    productionPolicy: 'OFFLINE_BENCHMARK_ONLY',
    keySignals: [
      '1,000 actions', '37 domains', 'MCQ action recognition', 'binary positive/negative recognition',
      '0/1/2/3-shot in-context examples', 'football action examples such as targeting and sweep',
      'training transcript', 'training transcript_title', 'single_action', 'validation split',
    ],
  },
  {
    id: 'SPORTR',
    name: 'SportR — Multimodal Sports Reasoning Benchmark',
    purpose: 'Evidence-grounded sports reasoning, rule/tactic recognition and localization discipline.',
    bestFor: [
      'visual grounding',
      'tactic recognition',
      'rule-aware reasoning',
      'macro-to-micro evidence description',
      'bounding-box-supported claims',
      'progressive perception-to-reasoning QA',
      'human-authored rationale structure as evaluation supervision',
    ],
    notFor: [
      'using human rationales as opponent facts',
      'embedding restricted media in production',
      'treating generic sports tactics as VQC opponent-specific evidence',
    ],
    access: 'Annotations/QA are public; media access is gated on Hugging Face.',
    licenseOrTerms: 'Annotations are CC BY-NC 4.0; media is non-commercial research-use only under access terms. VQC does not bundle restricted media.',
    reliability: 'HIGH',
    productionPolicy: 'OFFLINE_BENCHMARK_ONLY',
    keySignals: [
      '4,789 images', '2,052 video clips', '20,000+ QA pairs', '6,841 human-authored rationales',
      'visual grounding/bounding boxes', 'foul/rule reasoning', 'offensive/defensive tactic recognition',
      'progressive question difficulty',
    ],
  },
  {
    id: 'SPORTS_1M',
    name: 'Sports-1M',
    purpose: 'Broad sports-domain recognition and negative/background prior only.',
    bestFor: [
      'distinguishing American-football scenes from unrelated sports/video content',
      'broad scene-level sports recognition',
      'historical large-scale video representation learning context',
    ],
    notFor: [
      'formation classification',
      'coverage classification',
      'run/pass concept labels',
      'player assignment inference',
      'fine-grained tactical supervision',
    ],
    access: 'Historic YouTube-derived dataset introduced with large-scale video classification work.',
    licenseOrTerms: 'VQC does not redistribute videos/IDs; source is used only as a methodological broad-domain prior.',
    reliability: 'LOW',
    productionPolicy: 'METADATA_ONLY',
    keySignals: ['~1M / 1.1M YouTube videos', '487 sports classes', 'scene-level sports labels'],
  },
];

export const VQC_EXTERNAL_CURRICULUM_CORE = `
VQC 7.2.0 — EXTERNAL DATASET CURRICULUM

SOURCE PRECEDENCE
1. CURRENT VQC VIDEO + CURRENT-RUN FRAMES.
2. DETERMINISTIC VQC geometry/semantic rules.
3. Current-run Film Tagger / Formation Verifier / Tactical / QC evidence.
4. External curriculum priors from vetted datasets.
5. Generic football expectation.
External datasets NEVER become opponent-specific facts. They teach how to look, count, compare and challenge a classification.

SUPERVISION QUALITY
- NFL Big Data Bowl 2025 is strongest for numeric pre-snap geometry, tracking, situation and labeled run/coverage supervision.
- Football Player Tracking annotations are strongest for detecting/counting/tracking players in coaches-view film.
- MUVY is strongest for camera/viewpoint robustness, blur/occlusion and multi-view consistency.
- VideoNet is strongest for action-recognition methodology and positive-vs-negative few-shot discrimination.
- SportR is strongest for evidence grounding, localization, rule/tactic reasoning structure and adversarial verification.
- Sports-1M is ONLY a broad scene/domain prior. It must never drive tactical labels.

HARD RULE
Never transfer a label from an external example to the current snap because it 'looks similar' in a vague sense. Re-derive the current snap from its own visible evidence.
`;

export const VQC_BIG_DATA_BOWL_MEMORY = `
NFL BIG DATA BOWL 2025 MEMORY
Use the dataset as a structural curriculum for what can be measured or labeled, not as a lookup table for the current opponent.

PLAY-LEVEL SUPERVISION
- receiverAlignment explicitly enumerates receiver structures such as 0x0, 1x0, 1x1, 2x0, 2x1, 2x2, 3x0, 3x1 and 3x2. This reinforces that numeric geometry is a first-class label.
- offenseFormation is a broad formation field. If its wording conflicts with directly counted receiverAlignment-style geometry, VQC geometry wins.
- pff_runConceptPrimary / pff_runConceptSecondary provide run-concept supervision. Use these categories to improve visual key recognition, never to infer a current run without OL/mesh/RB evidence.
- pff_runPassOption identifies RPO examples. VQC still requires the actual mesh/read/pass option to be visible before calling RPO.
- pff_passCoverage and pff_manZone provide coverage/man-zone supervision. VQC must still read post-snap responsibilities on current film.
- playAction, dropbackType, dropbackDistance, passLocationType, timeToThrow, timeInTackleBox, timeToSack, rushLocationType, passResult and passLength reinforce QB/run/pass temporal cues and outcomes.
- down, yardsToGo, field position, game clock, score and expected-points fields reinforce situational scouting dimensions; they do not prove scheme by themselves.

TRACKING SUPERVISION
- frameType separates before/during/after-snap regions.
- event can mark ball snap, pass release, catch, tackle and related temporal landmarks.
- x/y are field coordinates; s/a/dis describe movement; o/dir distinguish body orientation from motion direction.
- Use the snap frame to learn clean spatial census: OL core, eligible distribution, backfield occupancy, defensive depth and leverage.
- Spatial labels must be normalized for playDirection before comparing left/right or field-space templates.

PLAYER-PLAY SUPERVISION
- wasInitialPassRusher distinguishes designed/initial rush participation from later pursuit.
- causedPressure distinguishes outcome pressure from simple rush participation.
- tackleForALoss / tackle assists / interceptions / fumble recoveries are outcome labels and must not redefine the underlying scheme.

FORMATION LESSON
A 3x1 numerical structure is not allowed to become 2x2 because the offense is 'spread out'. Numeric receiver alignment is a stronger structural description than stylistic wording.
`;

export const VQC_PLAYER_TRACKING_MEMORY = `
FOOTBALL PLAYER TRACKING DATASET MEMORY
- Learn to detect every visible football player before tactical naming. A missed slot/TE/wing can change 2x2 into 3x1, so player census quality is a prerequisite for formation quality.
- Use multi-frame continuity to recover a player temporarily hidden by another body, motion blur or camera movement.
- Separate player detections from background regions. Do not treat sideline personnel as on-field formation players.
- Coaches-view examples are useful for VQC because they resemble sideline/end-zone scouting perspectives more closely than broadcast closeups.
- Track identity across nearby frames so the same motion player is not double-counted.
- The public repository includes player annotations, background annotations and player tracks; it does NOT itself provide modern tactical labels. Therefore it may support WHERE/WHO IS VISIBLE, not WHAT COVERAGE/CONCEPT IT IS.
- Historic raw-video acquisition instructions must not be treated as a production dependency. VQC must work from lawfully supplied local/GCS film.
`;

export const VQC_MUVY_MEMORY = `
MUVY MULTI-VIEW ROBUSTNESS MEMORY
- Real video can shake, blur, crop, occlude players and change viewpoint abruptly. Camera quality is part of evidence confidence.
- Maintain viewpoint-aware uncertainty: a field-level conclusion visible in one view may be UNKNOWN in another.
- Cross-view consistency principle: if two independent views of the same action are available, compare player count, ball location and spatial relationships before raising confidence.
- Use frame-level object grounding to ensure tactical claims refer to real players/ball rather than field markings, sideline figures or officials.
- Distinguish players, referees and ball when visible. An official must never contaminate box count or receiver census.
- When blur/occlusion prevents exact identity, preserve track continuity only if visual evidence supports it; otherwise create uncertainty rather than hallucinating the missing player.
- Multi-view data teaches camera robustness; it does NOT itself authorize a Trips/Coverage/Run label without football-specific evidence.
`;

export const VQC_VIDEONET_MEMORY = `
VIDEONET ACTION-RECOGNITION MEMORY
- Treat fine-grained football recognition as a discrimination problem, not free-form storytelling.
- For every proposed action/concept, consider at least one visually plausible negative alternative.
- Positive evidence must identify the defining motion/relationship; negative evidence must identify what required feature is absent.
- Few-shot method: compare structure/action keys, not uniforms, team colors, broadcast graphics or superficial scene similarity.
- Binary recognition is useful for questions such as: 'Is a sweep present?', 'Is a targeting-type contact present?', 'Is there a designed rollout?', but VQC must formulate football-specific evidence tests rather than blindly transferring dataset labels.
- Hard negatives are valuable: clips from the same sport and similar situation but a different action should reduce shortcut learning.
- Transcript/title-derived training examples may contain linguistic shortcuts. In VQC, visual evidence outranks title/transcript wording.
- Action recognition does not replace formation/front/coverage taxonomy; it supplements temporal recognition.
`;

export const VQC_SPORTR_MEMORY = `
SPORTR EVIDENCE-GROUNDED REASONING MEMORY
Use a compact visible-evidence protocol rather than an unconstrained narrative:
1. LOCATE: identify the relevant players/area of the frame.
2. DESCRIBE: state the observable action or alignment.
3. GROUND: cite frame indices / visible relationships supporting the statement.
4. CLASSIFY: assign the football label only after the evidence is stated.
5. CHALLENGE: test a realistic alternative explanation.
6. DECIDE: VALID / CONTESTED / UNKNOWN at the field level.

- Visual grounding matters: a correct label for the wrong visual reason is not accepted.
- Progressive reasoning matters: perception -> classification -> tactical interpretation. A failure at perception must cap downstream confidence.
- Human-authored reasoning examples are benchmark supervision, not opponent facts; require current-snap evidence.
- Tactic recognition must remain connected to specific visible evidence and not generic football memory.
- When a rule/tactic conclusion depends on a contact point or specific player relationship, require frame-local evidence rather than broad scene context.
`;

export const VQC_SPORTS1M_MEMORY = `
SPORTS-1M BROAD-DOMAIN MEMORY
- Use only as a weak prior that the footage belongs to American football and contains sport-like temporal motion.
- Do NOT use Sports-1M-style broad labels for scheme classification.
- Broad sports recognition is insufficient for Trips vs Doubles, Zone vs Duo, Cover 3 vs Quarters, pressure family, protection or assignment.
- If broad context and fine-grained VQC evidence disagree, fine-grained current evidence wins.
`;

export const VQC_EXTERNAL_FORMATION_MEMORY = `
EXTERNAL FORMATION / GEOMETRY MEMORY
- Big Data Bowl receiverAlignment makes numeric distribution explicit; preserve this discipline in film: count first, name second.
- Player-tracking supervision reinforces complete census and multi-frame continuity so motion/occlusion does not cause a missing slot/TE.
- MUVY reinforces camera-aware uncertainty when a receiver is cropped or blurred.
- VideoNet-style hard negatives require comparing 3x1 vs 2x2, Trips Bunch vs ordinary condensed Trips, and Empty 3x2 vs 11P with an RB still in the backfield.
- SportR-style grounding requires frame-index evidence for the count.
- Sports-1M contributes no fine-grained formation authority.
`;

export const VQC_EXTERNAL_TACTICAL_MEMORY = `
EXTERNAL TACTICAL MEMORY
- Big Data Bowl labeled run concept and pass-coverage fields are curriculum examples for learning visual cues, not shortcuts.
- Use tracking movement around the snap to distinguish static alignment from post-snap responsibility.
- VideoNet-style binary/hard-negative logic: for each specific concept, name the strongest plausible alternative and the discriminating visual feature.
- SportR-style grounding: tactical conclusions must cite evidence and survive an adversarial review.
- MUVY-style viewpoint discipline: do not reduce confidence in well-visible OL/front data merely because secondary data is cropped; confidence is field-specific.
`;

export const VQC_EXTERNAL_QC_MEMORY = `
EXTERNAL BENCHMARK QC MEMORY
Before VALIDATED:
- Census completeness: could a cropped/occluded player change the numeric formation?
- Temporal correctness: is the evidence really at the snap / relevant post-snap interval?
- Hard negative: what nearby label would a weaker model confuse this with, and what visible feature rules it out?
- Grounding: are the cited frames actually sufficient?
- Viewpoint: could camera geometry distort depth/spacing?
- Source discipline: no external curriculum label is allowed to substitute for current-snap evidence.
`;

export const VQC_EXTERNAL_SCOUT_MEMORY = `
EXTERNAL SCOUTING MEMORY
- Big Data Bowl demonstrates useful conditioning dimensions: down, distance, field position, receiver alignment, formation, run concept, coverage, man/zone, play action, dropback type and outcome.
- Use these as candidate dimensions for VQC tendency segmentation only when current VQC snaps have valid field-level evidence.
- Player-tracking / MUVY / VideoNet / SportR sources improve perception and reasoning quality; they do not add opponent sample size.
- Sports-1M never contributes tactical tendency evidence.
`;

export const VQC_EXTERNAL_SPECIAL_TEAMS_MEMORY = `
EXTERNAL SPECIAL TEAMS MEMORY
- MUVY viewpoint/occlusion rules apply strongly to kick plays where ball flight and coverage lanes may leave the frame.
- Player-tracking discipline applies to gunner/contain/returner census and avoiding double-counting during camera pans.
- VideoNet action-discrimination discipline applies to differentiating kick/return/fake/contact events when visually supported.
- SportR grounding requires specific frames for foul/contact/tactic statements.
- External data does not replace direct measurement of hang time, operation time, kick location or lane integrity.
`;
