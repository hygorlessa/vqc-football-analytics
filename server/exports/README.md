# Playbook & Workbook Exports

## Overview
Excel playbook workbook generator supporting V4 (12 sheets) and V5 (18 sheets including `FIELD_CONFIDENCE`) specifications.

## Interface
- `[excelService.ts:ExcelExportService.generateV4Workbook]`, `[excelService.ts:ExcelExportService.generateV5Workbook]`: Generates multi-sheet XLSX buffer from snaps, tendencies, and vulnerabilities.
- `[excelService.ts:ExcelExportService.flattenSnapRow]`: Flattens nested `SnapMaster` objects and surfaces field-level confidences.

## Invariants
- `[excelService.ts:flattenSnapRow]`: Nested object fields must not serialize as `[object Object]`; field-level confidences are mapped to dedicated columns.
- `[excelService.ts:ExcelExportService]`: Preserves backward-compatible 12-sheet V4 and 18-sheet V5 schema layouts.

## Side Effects
- `[excelService.ts:XLSX.write]`: Generates in-memory binary spreadsheet buffers.

## Verification
- Run: `npm test`
