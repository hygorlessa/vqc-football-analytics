# VQC v6.0 Master Specification — Virtual Quality Control & Advance Scout

## 1. Mission & Core Philosophy

**VQC (Virtual Quality Control & Advance Scout)** is a specialized American Football film analysis, quality control, tendency engine, and game-planning platform built for college and professional coaching staffs.

### 1.1 The Evidence Hierarchy
All data and workflows in VQC must strictly obey the 7-stage football evidence hierarchy:

```text
EVIDENCE
  → INTERPRETATION
    → QC (DISPROVE AUDIT)
      → VALIDATED DATA
        → TENDENCY
          → VULNERABILITY (VPS)
            → GAME PLAN
```

1. **EVIDENCE (`RawObservation`)**: Directly visible physical facts on film and high-density extracted snap frames (e.g., *"Offense aligns in 3x1 to the field; boundary corner aligned 7 yards off #1 with outside shade; backside guard pulls right at snap"*).
2. **INTERPRETATION (`TacticalAnalysis`)**: Coaching synthesis of scheme, leverage, conflict, and primary/alternative hypotheses (e.g., *"Primary: COVER 3 SKY (HIGH); Alternative: COVER 3 MATCH / RIP-LIZ (MEDIUM)"*).
3. **QC (`QCReview`)**: Active attempt to **disprove** the tactical analysis across 6 mandatory audit pillars:
   - `evidenceConflict`: Does raw visual evidence contradict the tactical classification?
   - `classificationConflict`: Are multiple concepts equally plausible from the visible angle?
   - `cameraLimitation`: Does the conclusion depend on an off-screen player (e.g., naming deep coverage from an Endzone clip)?
   - `assignmentAssumption`: Does the analysis pretend to know the opponent's private playbook rules?
   - `resultBias`: Is a scheme judged solely by physical execution outcome?
   - `confidenceInflation`: Is stated confidence higher than the visual evidence warrants?
4. **VALIDATED DATA (`SnapMaster`)**: Only snaps audited by QC (or explicitly validated/reclassified by a coach with an audit log entry in `RevisionLogEntry`) enter the analytics denominator with full weight (`useInAnalytics = 'YES'`, `analyticsWeight = 1.0`) or limited weight (`useInAnalytics = 'LIMITED'`, `analyticsWeight = 0.5`).
5. **TENDENCY (`TendencyRecord`)**: Deterministic server-calculated conditional rates, baseline rates, lift, and V5 Pattern Scores using **identifiable denominators only** (`UNKNOWN` and `null` outcomes are never included in the denominator).
6. **VULNERABILITY (`VulnerabilityRecord`)**: Deterministic Vulnerability Priority Score (`VPS = Frequency (1-5) + Confidence (1-5) + Inducibility (1-5) + Exploitability (1-5)`, 0–20 scale). Every target must be **Repeatable**, **Inducible**, and **Punishable**.
7. **GAME PLAN (`GamePlanCard` & `SituationalSection`)**: Actionable `ATTACK`, `ALERT`, and `AVOID` cards with mandatory **Counter-Counter** structure (`OBSERVED BEHAVIOR → CONFLICT CREATED → HOW TO INDUCE IT → OUR PRIMARY ATTACK → EXPECTED DEFENSIVE ANSWER → OUR COUNTER`).

---

## 2. Zero-Fabrication & Camera-Awareness Mandate

- **`UNKNOWN` is a first-class football state**: Never pre-populate or fabricate `11P`, `TRIPS`, `4-2-5 NICKEL`, `OVER`, `2-HIGH`, `4-MAN`, or `COVER 3 SKY` before actual visual analysis.
- **Nullable Quantitative Fields**: Numeric and boolean fields (`boxCount`, `pressureCount`, `yardsGained`, `down`, `distance`, `yardLine`, `quarter`, `success`, `explosive`, `turnover`, `penalty`) must be `null` until observed or entered by a coach.
- **No Silent AI Fallbacks**: If Vertex AI Gemini fails, times out, or returns an invalid schema, the server must report an explicit error state (`FAILED`) and never substitute hardcoded football values.
- **Deterministic Server Math**: Gemini interprets visual football evidence; deterministic TypeScript server engines compute all denominators, conditional rates, baseline rates, lift, V5 Pattern Scores, and VPS scores.

---

## 3. Production Cloud Architecture

1. **Frontend**: React 19 / TypeScript SPA preserving the VQC command-center interface.
2. **Authentication**: Firebase Authentication (Email/Password + Google Sign-In) with `firebase-admin` Bearer ID token verification on all `/api/*` endpoints.
3. **Video Storage & Upload**: Private Google Cloud Storage bucket with Uniform Bucket-Level Access and browser-to-GCS direct resumable `PUT` uploads (`>32 MB` and full game cuts supported without passing video binaries through the Node.js request body).
4. **Video Processing (`ffmpeg` / `ffprobe`)**:
   - Inspects uploaded video metadata (`durationSeconds`, `fps`, `width`, `height`, `codec`).
   - Slices snap sub-clips (`clipStartSeconds` to `clipEndSeconds`) to `gs://<bucket>/.../snaps/<snapId>/clip.mp4`.
   - Extracts 12 high-density JPEG frames around `snapMomentSeconds` (`-1.5s`, `-0.75s`, `-0.25s`, `0.0s`, `+0.125s`, `+0.25s`, `+0.5s`, `+0.75s`, `+1.0s`, `+1.5s`, `+2.0s`, `+3.0s`) to `gs://<bucket>/.../snaps/<snapId>/frames/`.
5. **Multimodal AI (`@google/genai` on Vertex AI)**:
   - Uses direct `gs://bucket/object` URIs without Gemini Files API intermediate registration.
   - **Film Tagger (`GEMINI_FAST_MODEL`, default `gemini-2.5-flash`)**: Receives `gs://` snap video clip + 12 `gs://` extracted frame JPEGs.
   - **Tactical Analyst (`GEMINI_DEEP_MODEL`, default `gemini-2.5-pro`)**: Receives structured `RawObservation[]` + 12 `gs://` extracted frame JPEGs.
   - **QC Validator (`GEMINI_DEEP_MODEL`, default `gemini-2.5-pro`)**: Receives `gs://` snap video clip + 12 `gs://` extracted frame JPEGs + `RawObservation[]` + `TacticalAnalysis`.
6. **Persistence**: Google Cloud Firestore (Native Mode) with tenant isolation by `ownerId` / `teamId`.
