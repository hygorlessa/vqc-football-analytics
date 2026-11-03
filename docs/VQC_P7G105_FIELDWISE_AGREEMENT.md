# VQC P7-G10.5 — Fieldwise formation agreement (DEVELOPMENT only)

**Status: experimental, read-only, on a separate branch. No merge/deploy/model inference.**

Motivation: a broad label such as `DOUBLES / 2x2` is insufficient to say whether the AI recognized a Double Tight structure, personnel, TE alignments, bunch, stack or spacing. Names such as Trey/Deuce depend on a documented playbook scope and are not automatically factual because their vocabulary is available.

The isolated evaluator `server/football/formationDevelopmentComparisonP7G105.ts` accepts:
- A separate, append-only, human **COACH_REVIEWED** developmental annotation from P7-G10.4;
- An original current-run AI geometry payload and optional independently frame-cited side/surface observations;
- An explicit DEVELOPMENT scope with snapId, evidenceVersion, analysisRunId and verified frame indices.

The evaluator does **not** access a database, private clips, GOLD data, HOLDOUT, or network, and cannot write to any existing persisted model/coach analytics fields.

## Evidence and scoring

For each field, the independent comparison yields `MATCH`, `MISMATCH`, `NOT_COMPARABLE`, or `CONTESTED`. Unknown/absent evidence is **not a negative example** and is **not counted as a match**.

Fields: offense-relative left/right distribution, side, backfield eligibility count; left/right TE attached, wing/H alignment, grouping and spacing; a separate non-scored nomenclature placeholder. A legacy model geometry **cannot** score TE/wing/spacing/grouping without additional structured and frame-cited surface evidence.

Internal geometry contradictions are CONTESTED and do not enter agreement denominators. No smoothing or assumed best-case results: `knownDenominator = matches + mismatches`; an empty denominator has `agreementRate: null`.

Existing F2F D01–D06 frozen reference audits must not be altered or silently migrated to this schema. A fresh, independently reviewed developmental sidecar can be created later, preserving its lineage and history, if explicitly authorized. The D01 exposed example remains distinguishable from blind developmental samples.

## Next gates

1. Synthetic regression tests and TypeScript compile on an immutable SHA;
2. Repository-hosted CI including media, Python, Chromium and security audits;
3. A dedicated, source-aware coach UI / analysis comparison, **only after** independently validated field semantics;
4. Any real-video coach benchmarking requires explicit independent human review and a separate development protocol; HOLDOUT isolation remains mandatory.

**No tactical accuracy claim is made by passing the synthetic tests.**
