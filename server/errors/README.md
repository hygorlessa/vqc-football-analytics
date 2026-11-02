# Domain Errors & Quota Handling

## Overview
Structured domain error classes and Vertex AI quota exhaustion handling with safe HTTP response serialization.

## Interface
- `[vqcErrors.ts:VQCBaseError]`: Base domain error class with `errorCode`, `failedStage`, `retryable`, `httpStatus`, `context`, and `failedAt`.
- `[vqcErrors.ts:StorageNotConfiguredError, UploadSessionError, MediaProcessingError, FrameExtractionError, VertexAIError, VertexQuotaExhaustedError, AuthorizationError, StructuredOutputError]`
- `[vertexQuotaHandling.ts:isVertexQuotaExhaustion]`: Detects 429 and `RESOURCE_EXHAUSTED` errors from provider payloads.
- `[vertexQuotaHandling.ts:asVertexInvocationError]`: Wraps provider errors into structured domain classes.
- `[vertexQuotaHandling.ts:sendAIError]`: Express error response handler returning 429 with `WAIT_AND_RESUME_MANUALLY` guidance.

## Invariants
- `[vqcErrors.ts:VQCBaseError]`: Every error carries machine-readable `errorCode`, HTTP status, and retryability flag.
- `[vertexQuotaHandling.ts:isVertexQuotaExhaustion]`: Error detection inspects provider status/code without leaking prompt text, project IDs, or credentials.

## Side Effects
- `[vertexQuotaHandling.ts:sendAIError]`: Writes HTTP response headers (`Cache-Control: no-store`) and JSON payloads to Express client.

## Verification
- Run: `npm test`

