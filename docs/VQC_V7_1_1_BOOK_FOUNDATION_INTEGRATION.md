# VQC v7.1.1 — Foundational Football Reference Integration

## Purpose

VQC v7.1.1 adds a new foundational knowledge layer distilled from **Football For Dummies, 7th Edition** by Howie Long with John Czarnecki (2023). The source is used as a foundational teaching/reference layer for basic football recognition and film-reading discipline.

The source text is **not embedded verbatim**. The code contains paraphrased, compact football principles so the application does not redistribute the copyrighted book and does not carry a 22 MB PDF into every deployment.

## Chapters emphasized

The reference layer primarily draws from the book's football-teaching sections on:

- Quarterback fundamentals and reading defenses
- Passing game / receiver alignment and routes
- Running backs and offensive formations
- Offensive line / blocking vocabulary
- Offensive strategy and defensive-front interaction
- Defensive line and linebackers
- Secondary responsibilities
- Defensive tactics / 4-3, 3-4, Over/Under, zone blitz, Cover 2 / Tampa 2
- Special teams: kickoff, kickoff return, FG/PAT, punt, punt return

## Precedence

The book-derived memory is intentionally subordinate to VQC's evidence system:

1. Current video/frames and deterministic formation geometry
2. VQC advanced taxonomy and current-run structured evidence
3. Book-derived foundational football memory
4. Generic football expectation

This prevents simplified textbook descriptions from overriding modern scheme evidence. Examples:

- Trips remains a numeric 3x1/1x3 classification even if the offense is broadly a "spread offense".
- Cover 2 does not imply the defense must be in base 4-3 personnel.
- Modern match coverage, creepers, simulated pressures, RPOs, Mint/Tite families, Palms and Rip/Liz remain governed by VQC's advanced curriculum.

## New source module

`server/prompts/footballFoundationalReference.ts`

Exports compact agent memories:

- `VQC_BOOK_FOUNDATION_CORE`
- `VQC_BOOK_FORMATION_MEMORY`
- `VQC_BOOK_OFFENSE_MEMORY`
- `VQC_BOOK_DEFENSE_MEMORY`
- `VQC_BOOK_SPECIAL_TEAMS_MEMORY`
- `VQC_BOOK_QC_MEMORY`
- `VQC_BOOK_SCOUT_MEMORY`

## Agent integration

### Film Tagger
Receives core + formation + offense + defense foundational memory. It must still produce visual observations first and classification second.

### Formation Verifier
Receives the formation reference with the foundational Trips/Empty/I/Split/Shotgun/Pistol distinctions, while deterministic receiver census remains authoritative.

### Tactical Analyst
Receives offensive and defensive reference layers to improve interpretation of blocking, route timing, front structure, linebacker flow and coverage logic.

### QC Validator
Receives a textbook-foundation error checklist to catch confusion between:

- formation vs offensive style
- personnel vs alignment
- shell vs coverage
- blitz presentation vs actual rush
- result vs design
- individual execution vs scheme

### Advance Scout
Receives foundational strategy guidance but remains data-first. Textbook strengths/weaknesses cannot become opponent facts without quantified VQC evidence.

### Special Teams Analyst
Receives foundational context for field position, punt roles, personal protector/gunners, kickoff lane behavior, FG/PAT protection, returns and measurable operation. Historical timing benchmarks are context only, never substituted for measured clip values.

## Accuracy goal

The new memory layer is designed to reduce basic football errors before advanced inference occurs. It is specifically complementary to the v7.1 multi-check formation architecture:

Film Tagger -> Formation Verifier -> deterministic geometry -> Tactical Analyst -> QC Validator.

A textbook memory cannot override a contradictory visual count. A 3x1 snap remains Trips.
