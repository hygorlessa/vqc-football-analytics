# VQC P7-G10.39 — Compositional scouting vocabulary (offline)

**Additive DEVELOPMENT classifier.** It does not replace the live scout
taxonomy or override existing film analytics, frozen GOLD/HOLDOUT, player
identity tracks or any AI inference.

The pre-existing ontology supported Trips, 2x2 Doubles, Empty and Quads,
but mixed EMPTY (backfield state) with numeric receiving-side geometry.
The new `describeScoutFormationP7G1039` keeps those independent:

- **Eligible-threat geometry:** 3x1/1x3 Trips; 2x2 Doubles; 4x1,
  1x4, 4x0, 0x4 Quads; 3x2/2x3; 5x0/0x5; 2x1/1x2;
  1x1; and any other legal count as an explicitly numeric distribution.
- **Backfield shape:** EMPTY, SHOTGUN, UNDER_CENTER, PISTOL,
  I, SPLIT_BACKS, FULL_HOUSE, OTHER or UNKNOWN, as provided
  by an observed source. A 4x1 EMPTY is simultaneously QUADS
  geometry + EMPTY backfield; a 3x2 EMPTY is not Trips.
- **Surface modifiers:** independently observed attached tight-end
  structure (double tight, single attached or no attached), wing,
  bunch, stack, condensed and nasty splits. Modifiers require
  separately reviewed frame indices and surface certainty.
- **Offense-relative strength:** LEFT/RIGHT/BALANCED only if the
  ball-direction orientation is established. Never equate raw
  screen-left with offensive left in drone or end-zone views.
- **Five-eligible accounting:** complete, incomplete, conflicting
  or unknown. Missing player counts do NOT silently turn into zero.
- **Playbook terms:** Deuce, Trey, Trio, Ace, Doubles etc. are
  program-dependent; no formation name is automatically inferred
  from geometry alone. An ambiguous playbook cannot be "verified"
  by counting receivers.
- **Personnel, motion, shell and coverage:** always unverified
  by this stage. They need independent player-role and temporal
  evidence, not camera type or formation shape.

The stage adds representative synthetic tests for at least 13
different offense-relative distributions, unobserved players,
contradictory counts, tight-end surfaces, bunk/stacks, non-confirmed
direction, and playbook-name abstention. No real video, GCS, model
or paid provider is accessed.

The next integration step must connect these structured fields to
field-level provenance and user-facing scout output, after a
coach-reviewed offline benchmark proves that new labels do not
increase false confidence. This PR alone does not prove tactical
detection precision or deploy changes.
