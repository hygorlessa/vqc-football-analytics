# Server Subsystem Blueprint

## Overview
Subtree root for the VQC Football Intelligence Express backend, grouping AI agents, analytics engines, cloud storage, database persistence, football taxonomy rules, and API endpoints.

## Subdirectories & Boundaries
- [ai](./ai/README.md): Vertex AI Gemini integration, multimodal specialist agent orchestration, and semantic validation.
- [analytics](./analytics/README.md): Deterministic analytical engines for tendencies, game plans, VPS vulnerabilities, and copilot reasoning.
- [config](./config/README.md): Cloud infrastructure configuration, GCP client initialization, and environment isolation.
- [curriculum](./curriculum/README.md): Football knowledge retrieval and evidence-grounded scout and special teams briefs.
- [db](./db/README.md): Firestore repository, seed data, and schema migration services.
- [errors](./errors/README.md): Structured domain error hierarchy and Vertex AI quota exhaustion handling.
- [exports](./exports/README.md): Excel playbook workbook generator for V4 and V5 specifications.
- [football](./football/README.md): Formation geometry rules and read-only scout presentation provenance sidecar.
- [middleware](./middleware/README.md): Firebase JWT and HTTP-only media session authentication and revocation.
- [prompts](./prompts/README.md): Multimodal system prompts and foundational football knowledge base.
- [routes](./routes/README.md): Express API router and per-UID rate limiting.
- [schemas](./schemas/README.md): Zod validation schemas and Google GenAI structured output definitions.
- [services](./services/README.md): Google Cloud Storage media operations, ffmpeg video processing, and audit verification.
- [types](./types/README.md): Core domain entity interfaces and factory helpers.

## Global Invariants
- Zero-Fabrication Invariant: No tactical default or football classification is invented; unanalyzed fields initialize strictly to `UNKNOWN` or `null` with explicit evidence maps.
- Evidence-First Analytics: All analytical insights, vulnerability scores (VPS), and game plan cards must cite verified supporting snap IDs and visual frame lineage.
- Multi-Tenant Isolation: All database operations, storage objects, and API endpoints enforce tenant ownership by user UID.

## Global Side Effects
- Network communication with Google Vertex AI generative inference endpoints.
- Read and write persistence in Firebase Firestore and Google Cloud Storage.
- Local process execution of ffmpeg / ffprobe for video sub-clip and frame extraction.

## Verification
- Run: `npm test`

