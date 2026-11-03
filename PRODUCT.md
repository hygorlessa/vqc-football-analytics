# VQC Football Intelligence — Product Specification

## Problem and Objective

American football coaches and quality control (QC) analysts face hours of labor-intensive video tagging and film breakdown. Errors or speculative guesses in charting fronts, coverage shells, offensive formations, and blitz packages contaminate game plans and tendency scouting.

**VQC (Video Quality Control & Football Intelligence)** delivers a high-integrity, automated film analysis system. It processes raw game film, extracts 12 deterministic high-density frames around the snap, runs a multi-agent AI verification pipeline (Film Tagger, Tactical Analyst, and QC Validator), and produces verifiable analytics without fabricated tactical data.

## Audience and Roles

- **Defensive & Offensive Coordinators**: Review verified tendency distributions, situational tendencies (down & distance, hash, personnel), and exploitability indicators.
- **Quality Control (QC) Coaches**: Audit AI-generated snap tags, inspect evidence frames, approve or reclassify contested snaps, and export comprehensive workbooks.
- **Position Coaches & Scouts**: Study player-specific identifiable traits, personnel matchups, and front/coverage geometry.

## Core Workflows

1. **Film Ingestion & Resumable Upload**:
   - Resumable chunked upload directly to Google Cloud Storage (`gs://analise-de-videos-vqc`) with session recovery.
2. **Deterministic Media Processing**:
   - `ffmpeg` / `ffprobe` extracts 12 canonical frame offsets clamped to clip boundaries, plus high-detail H.264 sub-clips.
3. **Multi-Agent Multimodal AI Pipeline**:
   - **Film Tagger**: Identifies formation, personnel, front, coverage, play type.
   - **Tactical Analyst**: Evaluates assignments, routes, blocking schemes, blitz paths.
   - **QC Validator**: Cross-checks against semantic rules, detects contradictions, assigns confidence scores.
4. **Evidence-First Analytics**:
   - **Tendencies**: Computes weighted rates (0.5 for limited/medium evidence) across all 15 football dimensions.
   - **Pattern Lab & Vulnerabilities**: Identifies scheme breakdowns with deterministic mathematical scoring (VPS).
   - **Game Plan**: Generates actionable game plan targets with verifiable snap citations.
5. **Multi-Format Export**:
   - Generates legacy V4 (12 sheets) and modern V5 (18 sheets, including `FIELD_CONFIDENCE`) Excel workbooks.

## Technical Constraints & Standards

- **Zero-Fabrication Policy**: Unanalyzed or occluded snaps must retain `UNKNOWN` / `null`. Never guess.
- **Tenant & Opponent Isolation**: Multi-tenant data segregation with isolated Knowledge Banks.
- **Current Version**: 7.4.0 (product line; see the versioning note in README.md).
