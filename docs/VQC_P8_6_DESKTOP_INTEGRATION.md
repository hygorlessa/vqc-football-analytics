# VQC P8.6 — Desktop integration staging candidate

Merge parents: P8.5 base e32e9dbbec3c3768ecfbf2d004d3121a13abe5fa and i18n PR #49 27d90843c9c4ebe7fb5bec89b21d6aed517e6705. Isolated development branch; no production/primary-branch merge or deploy.

All 26 paths of PR #49 have been integrated on top of P8.5. Seven overlapping files were reconciled hunk-wise so translation hooks coexist with P8.1/P8.5 mobile fixes and unified desktop film scroll. The real React FilmRoom Chromium fixture is now wrapped in LocaleProvider; otherwise it would fail to mount.

Gates: npm ci, npm run lint, npm test, Python offline tests, real Chromium FilmRoom with synthetic MP4, language variants and responsive preview, npm run build, read-only S1 client build and isolation. Treat previous independent branch CI as insufficient: exact-commit integrated CI must pass. GOLD/HOLDOUT, athlete scouting accuracy, mobile physical device, private-video/GCS/auth and production remain outside this gate. No paid inference or cloud deployment.

Coach notes and football technical taxonomy stay untranslated by design. Only the first layer of historical screen and report internationalization is delivered by PR #49.
