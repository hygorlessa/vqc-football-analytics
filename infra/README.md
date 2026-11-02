# Infrastructure (Terraform)

## Overview
Terraform infrastructure modules provisioning GCP resources (Cloud Run, Cloud Storage, Firestore Native, Artifact Registry, Vertex AI IAM, and API enablement) for VQC Football Intelligence.

## Interface
- `[variables.tf:var.project_id]`: Google Cloud Project ID for VQC production deployment
- `[variables.tf:var.region]`: Primary Google Cloud region (default: us-central1)
- `[variables.tf:var.firestore_location]`: Firestore Native Mode location (default: nam5)
- `[variables.tf:var.gcs_bucket_name]`: Globally unique private GCS bucket name for football film and frames
- `[variables.tf:var.allowed_cors_origins]`: Explicit CORS allowed origin list for resumable uploads
- `[variables.tf:var.gemini_fast_model]`: Vertex AI Gemini model identifier for Film Tagger (default: gemini-2.5-flash)
- `[variables.tf:var.gemini_deep_model]`: Vertex AI Gemini model identifier for Tactical Analyst and QC Validator (default: gemini-2.5-pro)
- `[variables.tf:var.container_image]`: Container image URI in Artifact Registry for Cloud Run (default: empty)
- `[outputs.tf:output.project_id]`: Exported GCP project identifier
- `[outputs.tf:output.gcs_bucket_name]`: Resolved private GCS bucket name for football film
- `[outputs.tf:output.runtime_service_account_email]`: Cloud Run runtime service account email (vqc-runtime-sa)
- `[outputs.tf:output.vertex_ai_service_agent_email]`: Vertex AI Service Agent identity granted bucket access
- `[outputs.tf:output.artifact_registry_repo]`: Artifact Registry Docker repository path
- `[outputs.tf:output.cloud_run_url]`: Deployed Cloud Run service URL or placeholder if undeployed
- `[main.tf:google_project_service.apis]`: 9 enabled GCP APIs (run, storage, firestore, aiplatform, identitytoolkit, iam, iamcredentials, artifactregistry, cloudbuild)
- `[main.tf:google_service_account.vqc_runtime]`: Least-privilege runtime service account (vqc-runtime-sa)
- `[main.tf:google_storage_bucket.film_archive]`: Private Cloud Storage bucket for video assets with CORS and lifecycle policies
- `[main.tf:google_firestore_database.default]`: Native-mode Firestore database instance with optimistic concurrency
- `[main.tf:google_artifact_registry_repository.vqc_repo]`: Docker repository (vqc-containers) for application containers
- `[main.tf:google_cloud_run_v2_service.vqc_app]`: Managed Cloud Run service instance (conditional on var.container_image)

## Invariants
- `[main.tf:google_storage_bucket.film_archive]`: public_access_prevention = 'enforced' and uniform_bucket_level_access = true ensure raw film and extracted frames cannot be accessed without authenticated or signed credentials.
- `[main.tf:google_storage_bucket.film_archive]`: force_destroy = false prevents accidental bucket deletion and permanent data loss.
- `[variables.tf:var.allowed_cors_origins]`: Prohibits wildcard ('*') origins to ensure secure browser-to-GCS resumable uploads.
- `[main.tf:google_service_account_iam_member.runtime_sign_blobs]`: Runtime service account signs V4 GCS blobs via self-impersonation (roles/iam.serviceAccountTokenCreator), requiring zero long-lived static JSON service account keys.
- `[main.tf:google_storage_bucket_iam_member.vertex_ai_bucket_viewer]`: Vertex AI service agent is strictly restricted to roles/storage.objectViewer on the private film bucket.
- `[main.tf:google_cloud_run_v2_service.vqc_app]`: Concurrency is strictly bounded (max_instance_request_concurrency = 1) with cpu_idle = false and 900s timeout for resource-intensive ffmpeg video slicing and AI pipelines.
- `[main.tf:google_firestore_database.default]`: Concurrency mode must be OPTIMISTIC with app_engine_integration_mode = 'DISABLED'.

## Side Effects
- `[main.tf:google_project_service.apis]`: Enables 9 Google Cloud APIs on the target GCP project.
- `[main.tf:google_service_account.vqc_runtime]`: Provisions service account vqc-runtime-sa and assigns project-level IAM roles (roles/datastore.user, roles/aiplatform.user, roles/iam.serviceAccountTokenCreator).
- `[main.tf:google_storage_bucket.film_archive]`: Provisions a persistent Google Cloud Storage bucket in var.region.
- `[main.tf:google_firestore_database.default]`: Provisions a default Firestore Native database in var.firestore_location.
- `[main.tf:google_artifact_registry_repository.vqc_repo]`: Provisions an Artifact Registry Docker repository in var.region.
- `[main.tf:google_cloud_run_v2_service.vqc_app]`: Provisions a Cloud Run v2 service (vqc-app) and grants roles/run.invoker to allUsers when var.container_image is provided.

## Verification
- Run: `npm test`

