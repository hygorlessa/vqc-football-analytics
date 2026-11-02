# Server Configuration & Infrastructure

## Overview
Cloud infrastructure configuration, Google Cloud / Firebase Admin client instantiation, and environment boundary isolation.

## Interface
- `[deploymentConfig.ts:DeploymentConfig]`: Authoritative configuration getters (`APP_SERVICE_NAME`, `GCP_PROJECT_ID`, `GCS_BUCKET`, `PUBLIC_APP_ORIGIN`)
- `[gcpConfig.ts:GCPConfig]`: `getProjectId()`, `getRegion()`, `getVertexLocation()`, `getBucketName()`, `getDiagnostics()`, `getFirestore()`, `getStorage()`
- `[environmentIsolation.ts:assertVqcServerIsolation]`: Enforces environment boundary separation between staging and production

## Invariants
- `[environmentIsolation.ts:assertVqcServerIsolation]`: Prohibits cross-environment project or bucket contamination (staging server prohibited from production storage/database).
- `[gcpConfig.ts:GCPConfig]`: `getDiagnostics()` requires both `GCP_PROJECT_ID` and `GCS_BUCKET` to report `isConfigured: true`.

## Side Effects
- `[gcpConfig.ts:initializeApp]`: Initializes Firebase Admin App singleton, Firestore connection client, and Google Cloud Storage client.
- Reads process environment variables (`process.env`).

## Verification
- Run: `npm test`

