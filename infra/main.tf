terraform {
  required_version = ">= 1.5.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
    google-beta = {
      source  = "hashicorp/google-beta"
      version = "~> 6.0"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

provider "google-beta" {
  project = var.project_id
  region  = var.region
}

data "google_project" "current" {
  project_id = var.project_id
}

locals {
  required_apis = [
    "run.googleapis.com",
    "storage.googleapis.com",
    "firestore.googleapis.com",
    "aiplatform.googleapis.com",
    "identitytoolkit.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com"
  ]
}

# 1. Enable Required Google Cloud APIs
resource "google_project_service" "apis" {
  for_each           = toset(local.required_apis)
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

# 2. Provision Vertex AI Service Agent Identity (for direct gs:// video/frame access)
resource "google_project_service_identity" "vertex_ai_sa" {
  provider   = google-beta
  project    = var.project_id
  service    = "aiplatform.googleapis.com"
  depends_on = [google_project_service.apis]
}

# 3. Least-Privilege Runtime Service Account for VQC Cloud Run
resource "google_service_account" "vqc_runtime" {
  account_id   = "vqc-runtime-sa"
  display_name = "VQC Cloud Run Runtime Service Account"
  description  = "Least-privilege identity for VQC API, ffmpeg frame extraction, GCS resumable uploads, Firestore, and Vertex AI Gemini"
  depends_on   = [google_project_service.apis]
}

# Grant Firestore read/write access
resource "google_project_iam_member" "runtime_firestore" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.vqc_runtime.email}"
}

# Grant Vertex AI Gemini invocation access
resource "google_project_iam_member" "runtime_vertex_ai" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.vqc_runtime.email}"
}

# Grant self-impersonation token creator so Cloud Run can sign V4 GCS playback URLs without JSON keys
resource "google_service_account_iam_member" "runtime_sign_blobs" {
  service_account_id = google_service_account.vqc_runtime.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.vqc_runtime.email}"
}

# 4. Private Google Cloud Storage Bucket for Football Film & Extracted Frames
resource "google_storage_bucket" "film_archive" {
  name                        = var.gcs_bucket_name
  location                    = var.region
  force_destroy               = false
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  cors {
    origin          = var.allowed_cors_origins
    method          = ["GET", "HEAD", "POST", "PUT", "DELETE"]
    response_header = [
      "Content-Type",
      "Content-Length",
      "Content-Range",
      "Content-Disposition",
      "Range",
      "Origin",
      "Authorization",
      "Location",
      "ETag",
      "x-goog-resumable",
      "x-goog-meta-*"
    ]
    max_age_seconds = 3600
  }

  lifecycle_rule {
    condition {
      age = 7
    }
    action {
      type = "AbortIncompleteMultipartUpload"
    }
  }

  depends_on = [google_project_service.apis]
}

# Bucket-level IAM: VQC Runtime Service Account can create resumable sessions, read MP4s, and write sliced clips/frames
resource "google_storage_bucket_iam_member" "runtime_bucket_object_user" {
  bucket = google_storage_bucket.film_archive.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.vqc_runtime.email}"
}

resource "google_storage_bucket_iam_member" "runtime_bucket_reader" {
  bucket = google_storage_bucket.film_archive.name
  role   = "roles/storage.legacyBucketReader"
  member = "serviceAccount:${google_service_account.vqc_runtime.email}"
}

# Bucket-level IAM: Vertex AI Service Agent can read private gs:// video clips and JPEG frames directly
resource "google_storage_bucket_iam_member" "vertex_ai_bucket_viewer" {
  bucket = google_storage_bucket.film_archive.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_project_service_identity.vertex_ai_sa.email}"
}

# 5. Cloud Firestore Native Database
resource "google_firestore_database" "default" {
  project                     = var.project_id
  name                        = "(default)"
  location_id                 = var.firestore_location
  type                        = "FIRESTORE_NATIVE"
  concurrency_mode            = "OPTIMISTIC"
  app_engine_integration_mode = "DISABLED"
  depends_on                  = [google_project_service.apis]
}

# 6. Artifact Registry for VQC Container Images
resource "google_artifact_registry_repository" "vqc_repo" {
  location      = var.region
  repository_id = "vqc-containers"
  description   = "VQC Application & FFmpeg Worker Container Repository"
  format        = "DOCKER"
  depends_on    = [google_project_service.apis]
}

# 7. Cloud Run Service (Deployed when container_image is provided)
resource "google_cloud_run_v2_service" "vqc_app" {
  count    = var.container_image != "" ? 1 : 0
  name     = "vqc-app"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    service_account                  = google_service_account.vqc_runtime.email
    timeout                          = "900s"
    max_instance_request_concurrency = 1

    scaling {
      min_instance_count = 0
      max_instance_count = 5
    }

    containers {
      image = var.container_image

      resources {
        limits = {
          cpu    = "2"
          memory = "2Gi"
        }
        cpu_idle = false
      }

      env {
        name  = "NODE_ENV"
        value = "production"
      }
      env {
        name  = "APP_SERVICE_NAME"
        value = "vqc-app"
      }
      env {
        name  = "GCP_PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "GCP_REGION"
        value = var.region
      }
      env {
        name  = "GCS_BUCKET"
        value = google_storage_bucket.film_archive.name
      }
      env {
        name  = "GEMINI_FAST_MODEL"
        value = var.gemini_fast_model
      }
      env {
        name  = "GEMINI_DEEP_MODEL"
        value = var.gemini_deep_model
      }
      # Cloud Run instances share no disk: logout revocation must live in Firestore.
      env {
        name  = "VQC_USE_FIRESTORE_MEDIA_REVOCATION"
        value = "true"
      }
    }
  }

  depends_on = [
    google_project_iam_member.runtime_firestore,
    google_project_iam_member.runtime_vertex_ai,
    google_storage_bucket_iam_member.runtime_bucket_object_user,
    google_storage_bucket_iam_member.vertex_ai_bucket_viewer
  ]
}

resource "google_cloud_run_v2_service_iam_member" "public_invoker" {
  count    = var.container_image != "" ? 1 : 0
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_service.vqc_app[0].name
  role     = "roles/run.invoker"
  member   = "allUsers"
}
