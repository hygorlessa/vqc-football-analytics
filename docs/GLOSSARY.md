# VQC Football Domain Glossary

This glossary defines terms that affect stored classifications and agent gates. Team-specific playbook names remain descriptive aliases unless a separate verified mapping exists.

## Formation census

The at-snap accounting of the five non-QB skill eligibles in the currently supported standard personnel contract. Every player belongs to exactly one bucket: offense-left, offense-right, or backfield. The Center, five-player OL core, and QB are excluded. A census whose total is not five is incomplete, double-counted, or an unsupported special-eligibility/jumbo surface and cannot promote a formation label.

## Personnel

The roster-position package, written as RB count followed by TE count (`21P` = two RBs, one TE). Personnel does not determine alignment. In particular, the first digit must not be copied into `backfieldEligibleCount`.

## Receiver distribution

The role-agnostic left/right geometry of eligible threats outside the backfield at the snap. Attached eligible TEs, wings/H-backs, WRs, slots, and flexed RBs count on the side where they align. Examples: `3X1`, `1X3`, `3X0`, `0X3`, and `2X2`.

## Backfield eligible count

The number of non-QB skill eligibles actually remaining in the backfield at the snap. It is separate from personnel and from QB alignment.

## Trips

Receiver-distribution family for a three-eligible surface: `3X1`/`1X3`, or `3X0`/`0X3` when two eligible backs remain in the backfield. A wide split, attached TE, flexed RB, Bunch, Stack, Condensed, Tight, or Nub presentation does not change the numeric family.

## Empty

A backfield state in which zero non-QB eligibles remain in the backfield, paired with an explicit distribution such as `3X2`. Empty is not a personnel package.

## Presentation

A modifier such as Bunch, Stack, Condensed, Tight, or Nub. Presentation never replaces the numeric receiver distribution.

## Rejected substitutions

- `Spread` is a spacing/style description, not a replacement for `3X1`, `2X2`, or another numeric distribution.
- `two RB personnel` is not synonymous with `two backs in the backfield`.
- body type is not proof of TE/RB roster role.
