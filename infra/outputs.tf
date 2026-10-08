output "project_id" {
  description = "Google Cloud Project ID"
  value       = var.project_id
}

output "gcs_bucket_name" {
  description = "Private GCS Bucket for VQC Football Film"
  value       = google_storage_bucket.film_archive.name
}

output "runtime_service_account_email" {
  description = "Least-privilege Cloud Run runtime service account email"
  value       = google_service_account.vqc_runtime.email
}

output "vertex_ai_service_agent_email" {
  description = "Vertex AI Service Agent granted storage.objectViewer on the film bucket"
  value       = google_project_service_identity.vertex_ai_sa.email
}

output "artifact_registry_repo" {
  description = "Artifact Registry Docker repository path"
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.vqc_repo.repository_id}"
}

output "cloud_run_url" {
  description = "Deployed VQC Cloud Run service URL (vqc-app)"
  value       = length(google_cloud_run_v2_service.vqc_app) > 0 ? google_cloud_run_v2_service.vqc_app[0].uri : "Not deployed yet (provide var.container_image)"
}
