# P7-G10.6 — Coach UI E2E with real localhost emulators

**Status:** browser/API/Firestore Emulator E2E passed for source `039406cb64837872636f88917e42124f18279e66`, on [workflow 40228226301](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40228226301). The full separate VQC Branch Verification for the same exact SHA is independently tracked; do not treat its result as covered by this specialized workflow.

## Tested flow

1. `tools/p7g106/main.tsx` mounts the **real** `FormationOntologyReviewPanel` from the application, under Vite on 127.0.0.1.
2. Browser logs in with an **Auth Emulator** synthetic coach (not a production Firebase account). The production `src/api/client.ts` attaches the emulator-issued ID token to real HTTP requests.
3. Express `createApp` + real `requireAuth` verifies the token against the emulator. All requests go to a loopback-only server.
4. Firestore Repository loads the synthetic, confirmed T=0 snap; the real ontology API validates the input and writes an append-only DEVELOPMENT record in `formationOntologyDevelopmentAnnotations`, via a Firestore Emulator transaction.
5. Browser shows confirmation; Admin SDK verifies exactly one record and its Double Tight / 2X2 fields. Page reload retrieves and displays the same record.
6. An unauthenticated HTTP call is rejected; a different user's authenticated GET and POST both return 404 rather than exposing the foreign snap.
7. Direct client Firestore read/write attempts are denied by the **actual committed security rules**.
8. A stale evidenceVersion/analysisRunId causes a subsequent UI submission to be rejected; persisted annotation count remains one.
9. Turning `VQC_P7G104_DEVELOPMENT_WRITES` off blocks the endpoint with 403 even with a valid owner token.
10. Historical `coachFormationReferences` remains empty in this synthetic test; QC and analytics flags of the original snap are unchanged.

## Isolation

The test refuses to run unless CI uses `demo-vqc-offline-runner`, both emulators resolve to localhost, all service-account/Firebase credentials are absent, and the opt-in flag `VQC_RUN_P7G106_EMULATOR_E2E=1` is explicitly set. It uses no private film, GOLD, HOLDOUT or paid inference. Test accounts, UI and data are synthetic.

No deployment or migration is performed. The `VQC_P7G104_DEVELOPMENT_WRITES` flag is **not** enabled in any real staging or production environment. The workflow only sets it to `true` inside its disposable GitHub-hosted test container using the demo-* project.

## Limits and next technical steps

- A localhost emulation success is **not** proof of a real staging deployment or of film interpretation quality.
- The test exercises the real browser component and API, but does not verify realistic visual detection against actual game footage or coach GOLD.
- No HOLDOUT accesses, migrations, AI retagging or recalibration are authorized.
- Maintain one DRAFT PR per stage; stage activation requires separate explicit authorization, integration review and a fresh full-workflow pass on the exact release commit.
- Future UI tests: mobile viewport, back/forward navigation, accessibility and more extensive error reporting.
- Future tactical tests: fieldwise observer/coach benchmark from independently reviewed DEVELOPMENT references and same-run evidence.

**Review links:** [PR #4](https://github.com/hygorlessa/vqc-football-analytics/pull/4) and [dedicated E2E](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40228226301).
