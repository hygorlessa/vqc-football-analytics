# VQC P7-G10.23 — Atomic audit stage publication

**State:** DRAFT, DEVELOPMENT engineering; no Cloud writes, Vertex billing,
deployment, merge, frozen GOLD/HOLDOUT reads, or real-film inference.

## Failure mode fixed
Before this change, Film Tagger, Tactical Analyst and QC Validator each
persisted observation/analysis-run/QC documents **separately** from
`updateSnap`. A worker could lose its Firestore lease, encounter a document
ID collision, or crash before its SnapMaster update, leaving a partial
artifact set with misleading audit lineage.

## Atomic stage transaction
The agents still perform video extraction/inference **outside any Firestore
transaction**. When inference returns:
1. Construct an immutable stage-specific artifact bundle: FILM_TAGGER
   (all AI observations + Film Tagger and Formation Verifier run records),
   TACTICAL_ANALYST (TacticalAnalysis + its run record) or QC_VALIDATOR
   (QCReview + its run record).
2. Fail closed on mismatched ownerId, gameId, snapId, evidenceVersion,
   analysisRunId, stage source, missing/duplicate document IDs, wrong agent
   combination, foreign child documents, unknown stage or >180 observations.
3. Firestore transaction **reads current snap first** and checks existence,
   strict owner, the original evidence version, held and unexpired lease
   token+epoch and same-field optimistic concurrency checks from P7-G10.22.
4. **Within the same transaction**, `tx.create` all immutable child
   documents and `tx.update` the intended SnapMaster stage fields.
   Creation is not an upsert: a conflicting child document ID fails the
   entire transaction, including the snap update.
5. Only after a successful commit are in-memory observation/TAC/QC lists
   advanced. The next stage can therefore use committed artifacts.

P7-G10.21 worker fencing and P7-G10.22 field-only CAS remain active. The
Firestore emulator E2E uses **synthetic** stage records in a separate test
snap to verify:
- successful Film Tagger + Formation Verifier child/run commit;
- a deliberate existing analysis-run ID aborts new observation creation
  **and** SnapMaster changes;
- a lost-lease predecessor cannot publish any artifact or alter SnapMaster;
- no real model access, service credentials or private media are required.

## Non-goals and remaining release gates
- No transaction across all four stages, model inference or Cloud Storage
  media objects. Each stage publishes its own atomic unit; a crash after
  Film Tagger commit can leave the next stage pending, correctly resumable
  under the existing stage verification contract.
- Coach revision logs written by `addRevision` before general snap updates
  are still independent and may need an atomic revision outbox.
- Firestore transactions are subject to document-write and payload limits;
  this stage caps observations at 180, but unusually large raw model output
  may require separately bounded storage. Do not truncate original evidence
  silently. Request idempotency and corrupted-document recovery still need
  stress tests.
- A fixed 20-minute lease requires a reviewed heartbeat strategy; paid
  inference may still spend funds after eventual lease expiry. A global
  fail-closed Vertex reservation/billing limit is separately tracked in
  issue #11 and is **not** implemented by this change.
- No real model accuracy, player identity, formation nomenclature or
  camera-wise performance gain can be inferred from synthetic tests.

Related issue: https://github.com/hygorlessa/vqc-football-analytics/issues/12
