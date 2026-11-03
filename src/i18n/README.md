# Internationalization (i18n)

## Overview
Client internationalization provider delivering English and Brazilian Portuguese (pt-BR) UI terminology dictionaries.

## Interface
- `[LocaleContext.tsx:LocaleProvider]`: React context provider establishing locale state and translation functions.
- `[LocaleContext.tsx:useLocale]`: Hook returning current locale (`'pt-BR' | 'en-US'`), language setter, and translate function `t(key)`.
- `[LocaleContext.tsx:LanguageSelector]`: Dropdown selector component for switching active application locale.
- `[LocaleContext.tsx:LocaleCode]`: Union type for supported locales (`'pt-BR' | 'en-US'`).

## Invariants
- Untranslated terms or missing dictionary entries fall back to returning the verbatim input key string `[LocaleContext.tsx:t]`.
- Application defaults to `pt-BR` when no saved preference exists in storage `[LocaleContext.tsx:LocaleProvider]`.

## Side Effects
- Reads and writes active locale selection under key `vqc_locale` `[LocaleContext.tsx:localStorage]`.

## Verification
- Run: `npm test`

