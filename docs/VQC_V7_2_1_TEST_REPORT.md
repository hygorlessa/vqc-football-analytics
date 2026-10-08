# VQC 7.2.1 — Repeated validation and outstanding gates

Date: 2026-10-08. The provided input was the complete v7.2.0 ZIP plus its upgrade patch. The genuine original v7.1.1 repository was NOT provided, therefore patch applicability against the 7.1.1 baseline cannot be proven.

## Verified in this environment
- SHA/ZIP verification: fixed sourceTree hash generation and independently checked every allowlisted file (number and hashes in RELEASE_MANIFEST.json). No raw external videos in release ZIP.
- Full project TypeScript **transpilation syntax** scan: 75 TS/TSX files before packaging, zero syntax diagnostic errors. This is not `tsc --noEmit`.
- `npm run test:offline`: 33 executed assertions in 7 suites, 33 passes, 0 failures (repeat after changes); two original suites were not loaded because `zod` and `xlsx` are absent.
- Fixture import with six synthetic source schemas: 7 accepted records, 2 intentional rejects (invalid receiver distribution and duplicate ID), 2 out-of-domain filtered rows. Nonzero strict import exit code was expected because test inputs deliberately contained bad rows. A clean one-source import returned zero errors.
- Actual FFmpeg and ffprobe invocation against an eight-second generated VIDEO clip: two snap timestamps, 12 and 10 resulting frames, 22 frame hashes. One frame near the video end was clamped; the first end-boundary attempt failed and the extractor was fixed and rerun successfully. A second independent synthetic video extraction also passed in the unit suite.
- Benchmark evaluator processed four mock human-label rows and two mock prediction sets and produced expected per-field confusions, coverage and abstention. These numbers are NOT real accuracy results.
- Source capability guard, rights-aware retrieval, source ID and duplicate checks, rejection of unknown coverages, source restriction to offline research, specialist-ID bindings and minimum tendency sample size tested deterministically.

## Unable to verify in this environment
- `npm run lint` blocked: missing `vite/client` types.
- `npm run build` blocked: missing `vite` binary.
- `npm test` blocked: missing `tsx` binary. Dependencies could not be reinstalled because registry DNS access is unavailable.
- No Google Cloud credentials or connected Gemini/Vertex account to execute real multimodal inference, staging Cloud Run deployment or Firestore persistence.
- No licensed full third-party dataset files, actual historical VQC film clips or human-reviewed real-game golden labels were attached in this turn; six importers were checked using **synthetic fixtures only**.

## Remaining release gates
1. Provision package dependencies in CI and run the entire 7.2.1 suite, typecheck and build (no skipped suites).
2. Provide licensed dataset exports that match and are verified against each source's actual schema; perform full counts, rejected-record inspection and data/rights approval.
3. Run real offense/defense/ST clips through all angles and phases, with human ground truth and video model access.
4. A/B retrieval OFF and ON, test claim provenance and hallucination rate, observe Vertex latency/cost, permissions and Cloud Run staging.
5. Only then assert readiness for production or improved football-model accuracy.

## Important boundaries
The package is a genuine implementation, but it does NOT embed/download third-party media, create model weights, fine-tune a model, or certify any objective football accuracy improvement. Current-snap VQC evidence remains the only source of opponent-specific claims.
