variable "project_id" {
  description = "Google Cloud Project ID for VQC production deployment"
  type        = string
}

variable "region" {
  description = "Primary Google Cloud region for Cloud Run, Vertex AI, and Cloud Storage"
  type        = string
  default     = "us-central1"
}

variable "firestore_location" {
  description = "Firestore Native Mode location (e.g., nam5 or us-central1)"
  type        = string
  default     = "nam5"
}

variable "gcs_bucket_name" {
  description = "Globally unique private GCS bucket name for American Football film & extracted frames"
  type        = string
}

variable "allowed_cors_origins" {
  description = "Allowed CORS origins for direct browser-to-GCS resumable uploads (never use '*')"
  type        = list(string)
  default = [
    "https://vqc-app-706973594445.us-central1.run.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173"
  ]
}

variable "gemini_fast_model" {
  description = "Vertex AI Gemini model for Film Tagger"
  type        = string
  default     = "gemini-2.5-flash"
}

variable "gemini_deep_model" {
  description = "Vertex AI Gemini model for Tactical Analyst and QC Validator"
  type        = string
  default     = "gemini-2.5-pro"
}

variable "container_image" {
  description = "Container image URI in Artifact Registry for the VQC Cloud Run service"
  type        = string
  default     = ""
}
