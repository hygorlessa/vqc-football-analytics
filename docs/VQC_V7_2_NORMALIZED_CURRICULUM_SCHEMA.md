# VQC v7.2 — Normalized External Curriculum Schema

The external-curriculum subsystem must keep third-party supervision separate from opponent-specific evidence. The normalized schema therefore stores source, modality, capabilities, labels, rights and provenance independently from `SnapMaster`.

## Core record
`ExternalCurriculumRecord` lives in `server/curriculum/normalizedCurriculum.ts`.

Required principles:
- raw external media is never bundled in a VQC release;
- external labels never write directly to `SnapMaster`;
- every record declares which capabilities the source is allowed to teach;
- Sports-1M is broad-domain recognition only;
- MUVY cannot directly label formation/coverage/run concept;
- Football Player Tracking cannot directly label tactics;
- VideoNet action labels are noisy training/benchmark labels, not opponent facts;
- SportR grounding/reasoning is research benchmark supervision, not current-game evidence;
- Big Data Bowl tactical labels are high-value curriculum supervision but must be re-derived from the current VQC film.

## Intended pipeline
External source → local authorized copy → source adapter → normalized curriculum record → offline curriculum/regression suite → prompt/few-shot selection → current snap analysis.

The current snap is always analyzed from its own video/frames. No external record may directly produce an opponent tendency, vulnerability or game-plan claim.
