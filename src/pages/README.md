# Application Page Views

## Overview
Top-level application views covering dashboard metrics, film room breakdown, QC auditing queue, advance scout dossiers, benchmark validation, cost tracking, tendencies, vulnerabilities, game planning, player profiles, special teams, and settings.

## Interface
- `[Dashboard.tsx:Dashboard]`: Overview page with KPI cards, pending audit counts, and quick-access film links.
- `[Games.tsx:Games]`: Game management page supporting new game creation and clip upload modals.
- `[FilmRoom.tsx:FilmRoom]`: Interactive video film room coordinating snap frames, 2D field, situation editor, and human reference panel.
- `[QCQueue.tsx:QCQueue]`: Quality control verification queue for inspecting flagged snaps and executing coverage reclassifications.
- `[AdvanceScout.tsx:AdvanceScout]`: Seven-section intelligence dossier viewer featuring situational tendencies, mascot copilot, and field diagram.
- `[TacticalIntelligence.tsx:TacticalIntelligence]`: Multi-dimensional scouting dossier and multimodal frame review.
- `[BenchmarkCenter.tsx:BenchmarkCenter]`: AI vs coach reference benchmark comparison dashboard across development and holdout partitions.
- `[CostIntelligence.tsx:CostIntelligence]`: Vertex AI token usage and estimated monthly expense monitoring dashboard.
- `[TendencyEngineView.tsx:TendencyEngineView]`: Situational tendency breakdown and custom Pattern Lab hypothesis tester.
- `[VulnerabilitiesView.tsx:VulnerabilitiesView]`: Vulnerability Priority Score (VPS) matrix ranking exploitable defensive schemes.
- `[GamePlanBoard.tsx:GamePlanBoard]`: Strategic game plan card generator and tactical play designer.
- `[PlayerProfilesView.tsx:PlayerProfilesView]`: Player tendency engine detailing press/off alignments, hip opening tells, and leverage.
- `[SpecialTeamsView.tsx:SpecialTeamsView]`: Special teams phase analysis across Punt, Punt Return, Kickoff, Kick Return, and FG units.
- `[OpponentsView.tsx:OpponentsView]`: Opponent directory and multi-tenant scouting setup.
- `[ExportsView.tsx:ExportsView]`: Multi-sheet Excel workbook export downloader (legacy V4 and 18-sheet V5) and raw JSON export.
- `[SettingsView.tsx:SettingsView]`: Engine configuration, prompt rule library, and Vertex AI flagship model smoke test.

## Invariants
- Presentation view mode switching (`'normal' | 'theater' | 'focus'`) must not remount `FilmPlayer` or reload video media `[FilmRoom.tsx:viewMode]`.
- Only snaps matching pending audit criteria or flagged for attention are eligible for coach reclassification `[QCQueue.tsx:isPendingAuditSnapRecord]`.
- Evaluation strictly segregates `DEVELOPMENT` cases from `HOLDOUT` test cases to prevent benchmark contamination `[BenchmarkCenter.tsx:BenchmarkPartition]`.

## Side Effects
- Fetches games, snaps, tendencies, and vulnerabilities from backend API on mount `[Dashboard.tsx:api.getGames]`.
- Dispatches snap updates and manual audit overrides to `/api/snaps/:id` `[FilmRoom.tsx:api.updateSnap]`.
- Downloads dynamic workbook blobs and triggers browser file save via ephemeral anchor elements `[ExportsView.tsx:fetch]`.
- Persists custom play designs in `localStorage` `[GamePlanBoard.tsx:localStorage]`.

## Verification
- Run: `npm test`

