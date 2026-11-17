# vendor/

## picomatch-4.0.8-vqc.1.tgz

A temporary, patched copy of [picomatch](https://github.com/micromatch/picomatch) (MIT, see the `LICENSE` inside the
package), wired in through `overrides` in `package.json`.

- **Why:** advisory GHSA-fc5q-39xc-vjpf (ReDoS in `analyzeRepeatedExtglob`, `lib/parse.js`, via patterns such as `+(*a)`
  and `*(*a)`) affects every published picomatch up to 4.0.7, and no fixed version exists. The CI gate requires zero
  npm advisories.
- **What differs from 4.0.7:** one check at the top of `analyzeRepeatedExtglob` in `lib/parse.js`, marked `VQC PATCH`.
  Nothing else changed. The version is `4.0.8-vqc.1` so that it sits outside the affected range `<= 4.0.7`; that makes the
  audit gate pass, it does **not** prove the patch closes every variant of the problem.
- **Known behavior change:** a repeated extglob whose branch mixes `*` with other content, such as `+(*.js)`, is read as
  literal text instead of matching.
- **Guard:** `tests/vqc-picomatch-redos.test.ts` fails if the installed picomatch is not this copy or if `+(*a)` becomes
  slow again.
- **Remove when:** upstream publishes a picomatch version above 4.0.7 with a fix. Then delete this file, the tarball,
  the `overrides` entry and the test, update the lockfile and re-run CI.

How it was made: `node_modules/picomatch` of 4.0.7 copied, the check added, `version` set to `4.0.8-vqc.1`, packed with
`npm pack`.
