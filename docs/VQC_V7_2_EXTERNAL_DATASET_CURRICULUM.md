# VQC v7.2.0 — External Football Dataset Curriculum

## Goal
Increase film-analysis precision without using the user's already-analyzed VQC film as training material. VQC 7.2 distills all previously identified external sources into a source-aware curriculum while refusing to treat external labels as facts about the current opponent.

## Global precedence
1. Current snap video + current extracted frames.
2. Deterministic VQC geometry/semantic rules.
3. Current-run agent evidence and independent QC.
4. External dataset curriculum.
5. Generic football theory.

External data may teach *how to look*; it may never answer *what this opponent did on this snap* without current-film evidence.

---

## 1) NFL Big Data Bowl 2025
Source: https://www.kaggle.com/competitions/nfl-big-data-bowl-2025/data

### What it contributes
This is the most tactically valuable external source because it combines NFL Next Gen Stats tracking with play-level and PFF labels.

### Game-level fields
`gameId`, `season`, `week`, `gameDate`, `gameTimeEastern`, `homeTeamAbbr`, `visitorTeamAbbr`, final scores.

### Situation/play fields used by VQC curriculum
`quarter`, `down`, `yardsToGo`, `possessionTeam`, `defensiveTeam`, `yardlineSide`, `yardlineNumber`, `absoluteYardlineNumber`, `gameClock`, pre-snap score, win probability, `expectedPoints`, penalties, yards, EPA.

### Formation and pre-snap supervision
- `offenseFormation`
- `receiverAlignment`: 0x0, 1x0, 1x1, 2x0, 2x1, 2x2, 3x0, 3x1, 3x2
- `playClockAtSnap`

VQC lesson: numeric geometry is first-class. A 3x1 count cannot be downgraded to 2x2 because the spacing looks “spread”.

### Passing / QB supervision
`passResult`, `passLength`, `targetX`, `targetY`, `playAction`, `dropbackType`, `dropbackDistance`, `passLocationType`, `timeToThrow`, `timeInTackleBox`, `timeToSack`, `passTippedAtLine`, `unblockedPressure`, `qbSpike`, `qbKneel`, `qbSneak`, `isDropback`.

### Run / concept supervision
`rushLocationType`, `pff_runConceptPrimary`, `pff_runConceptSecondary`, `pff_runPassOption`.

### Coverage supervision
`pff_passCoverage`, `pff_manZone`.

### Player-play supervision
Rush/pass/receiving outcome fields, tackle/TFL, interception/fumble fields, `wasInitialPassRusher`, `causedPressure`.

### Tracking supervision
`gameId`, `playId`, `nflId`, `frameType`, `displayName`, `frameId`, `time`, `jerseyNumber`, `club`, `playDirection`, `x`, `y`, `s`, `a`, `dis`, `o`, `dir`, `event`.

### How VQC uses it
- spatial census at the snap;
- formation geometry discipline;
- motion/trajectory reasoning;
- run-concept visual-key curriculum;
- man/zone and coverage curriculum;
- initial-rusher vs pressure-outcome distinction;
- situational dimensions for tendencies.

### What VQC refuses to do
- copy a PFF label onto unrelated current film;
- use outcome to back-fit scheme;
- let broad `offenseFormation` wording beat directly counted geometry.

Access is subject to competition rules; raw Kaggle data is not bundled.

---

## 2) Football Player Tracking Dataset
Source: https://github.com/trevorfiez/Football-Player-Tracking-Dataset

### Public repository contents
- `player_annotations/`
- `background_annotations/`
- `player_tracks/`
- `oregon_state_players/`

The repository contains annotations used for player detection/tracking, not the raw imagery.

### Historic coaches-view games listed by the project
2014 examples include SEA–SD Week 2, DEN–KC Week 2, SEA–DEN Week 3, NE–OAK Week 3, NE–KC Week 4, GB–CHI Week 4, GB–MIN Week 5, SEA–DAL Week 6, IND–HOU Week 6.

### VQC use
- player-vs-background discrimination;
- complete on-field player census;
- multi-frame identity continuity;
- occlusion recovery;
- preventing motion players from being counted twice;
- coaches-view domain adaptation;
- formation quality gate: if a slot/TE/wing may be missing, formation confidence must fall.

### Limitation
It is not a tactical-label source. It does not authorize coverage/run-concept labels. Historic video-download instructions are not a VQC production dependency.

---

## 3) MUVY
Sources:
- https://www.sciencedirect.com/science/article/pii/S2352340926005536
- https://zenodo.org/records/13883315

### 2026 dataset description
141 recordings, 31 events, seven sports including American football, ~3 h 15 min total footage. The dataset preserves relationships between independent views of the same sporting action.

### Annotation types
- video-level metadata;
- manually assigned camera viewpoint labels;
- frame-level spatial annotations;
- object detection for players, referees, goalkeepers and sports ball;
- original video / extracted frames / annotation hierarchy.

### Real-world failure modes represented
- camera shake;
- occlusion;
- blur;
- abrupt motion;
- handheld viewpoint variation;
- incomplete/cropped views.

### VQC use
- camera-quality confidence calibration;
- referee/player separation so officials do not contaminate box/receiver count;
- ball grounding;
- multi-view consistency checks;
- cross-view confidence boost only when independent views agree;
- field-specific UNKNOWN when one angle cannot support a classification.

### Limitation
MUVY is a vision/viewpoint dataset, not an American-football scheme-label dataset. It cannot directly prove Trips, coverage or run concept.

---

## 4) VideoNet
Sources:
- https://github.com/RAIVNLab/VideoNet
- https://huggingface.co/datasets/raivn/VideoNet

### Scale and task design
- 1,000 actions;
- 37 domains;
- MCQ: 4,000 test + 1,000 validation;
- Binary: 4,000 test examples;
- binary in-context setup supports 0/1/2/3 positive examples;
- six public benchmark JSONL configurations;
- training data is organized by domain and includes transcript-localized, transcript+title, single-action and validation Parquets;
- training rows create multiple VQA pairs per clip.

### American-football examples exposed by the dataset card
Examples include action-level concepts such as `targeting` and `sweep`, with positive and negative questions.

### VQC use
- turn ambiguous film classification into explicit discrimination tests;
- require a plausible negative alternative;
- define positive visual features and missing negative features;
- few-shot comparison should compare motion/relationships, never uniform/color/graphics;
- construct hard-negative tests within American football, not easy cross-sport negatives.

### Important anti-shortcut rule
Transcript/title-derived supervision can leak semantic shortcuts. VQC visual evidence always outranks transcript/title wording.

### Access policy
VideoNet is gated and requires acceptance of research/educational/copyright terms. VQC does not bundle or redistribute its videos. It is treated as offline benchmark/few-shot research material unless licensing is separately approved.

---

## 5) SportR
Sources:
- https://github.com/chili-lab/SportR
- https://huggingface.co/datasets/haotianxia/SportR

### Scale
- 4,789 images;
- 2,052 videos;
- 20,000+ QA pairs;
- 6,841 human-authored rationale annotations;
- image visual-grounding/bounding-box supervision;
- multiple sports including American football;
- rule-infraction and tactic-recognition tasks.

### VQC methodology adopted
A compact evidence protocol:
1. Locate the relevant players/region.
2. Describe the visible action/alignment.
3. Ground it in frame indices/spatial relationships.
4. Classify only after grounding.
5. Challenge with a plausible alternative.
6. Return VALID/CONTESTED/UNKNOWN at field level.

This is not hidden chain-of-thought storage. VQC persists concise evidence statements and provenance, not private reasoning traces.

### Why it matters
A model that gives the right label for the wrong reason is unsafe for scouting. Grounding must support the label.

### Access/license
Annotations are CC BY-NC 4.0; media is gated for non-commercial research and remains owned by original footage rights holders. Restricted media is never bundled into VQC production.

---

## 6) Sports-1M
Primary research source: https://research.google.com/pubs/archive/42455.pdf

### Scale
Approximately 1M–1.1M YouTube videos across 487 sports classes in the original large-scale video-classification work.

### VQC use
Only as a weak broad-domain prior:
- recognize American-football context;
- distinguish football footage from unrelated sports/video content;
- understand why large-scale scene pretraining can help visual representations.

### Explicit prohibition
Sports-1M is NOT tactical supervision. It must not influence Trips vs Doubles, front, coverage, run concept, protection or player assignment.

---

## Cross-source fusion architecture

### Perception layer
Football Player Tracking + MUVY
→ count/track players, viewpoint robustness, occlusion, ball/player/referee grounding.

### Geometry / structured football layer
NFL Big Data Bowl 2025
→ receiver distribution, tracking geometry, run/coverage labels, situational dimensions.

### Temporal/action layer
VideoNet
→ positive/negative action discrimination and few-shot comparison discipline.

### Reasoning/QC layer
SportR
→ grounding, localization, progressive perception→classification→interpretation verification.

### Broad-domain prior
Sports-1M
→ football scene recognition only.

### Current-film authority
All of the above remain below current VQC film, deterministic geometry, and current-run evidence.

---

## Production licensing policy
VQC does not package third-party raw media. Gated/non-commercial sources remain offline benchmark material. The release contains only source metadata, paraphrased methodological knowledge, mappings, tests and local-import tooling. Any future use of external media in production requires an explicit licensing review.
