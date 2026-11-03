<#
.SYNOPSIS
  Idempotent Google Cloud Provisioning Script for VQC (Virtual Quality Control & Advance Scout).
  Provisions APIs, Private GCS Bucket with CORS & Uniform Bucket-Level Access, Native Firestore,
  Artifact Registry, Least-Privilege Runtime Service Account, and Vertex AI Service Agent GCS access.

.PARAMETER ProjectId
  Google Cloud Project ID (required).

.PARAMETER Region
  Google Cloud Region (default: us-central1).

.PARAMETER BucketName
  Private GCS Bucket Name (default: vqc-film-<ProjectId>).
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$ProjectId,

  [Parameter(Mandatory = $false)]
  [string]$Region = "us-central1",

  [Parameter(Mandatory = $false)]
  [string]$FirestoreLocation = "nam5",

  [Parameter(Mandatory = $false)]
  [string]$BucketName = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($BucketName)) {
  $BucketName = "$ProjectId"
}

Write-Host "=== VQC v6.2 Google Cloud Provisioning ===" -ForegroundColor Cyan
Write-Host "Project ID   : $ProjectId"
Write-Host "Service Name : vqc-app"
Write-Host "Region       : $Region"
Write-Host "GCS Bucket   : gs://$BucketName"

if ($ProjectId -eq "analise-de-videos-vqc-staging") {
  throw "VQC S0: staging Spark provisioning is blocked until billing and budget approval."
}
if ($env:VQC_AUTHORIZE_CLOUD_PROVISIONING -ne "YES") {
  throw "VQC S0: explicitly authorize cloud provisioning before continuing."
}
gcloud config set project $ProjectId

# 1. Enable Required APIs
$apis = @(
  "run.googleapis.com",
  "storage.googleapis.com",
  "firestore.googleapis.com",
  "aiplatform.googleapis.com",
  "identitytoolkit.googleapis.com",
  "iam.googleapis.com",
  "iamcredentials.googleapis.com",
  "artifactregistry.googleapis.com",
  "cloudbuild.googleapis.com"
)
Write-Host "`n[1/7] Enabling Google Cloud APIs..." -ForegroundColor Yellow
gcloud services enable @apis --project=$ProjectId

# 2. Create Least-Privilege Runtime Service Account
$saName = "vqc-runtime-sa"
$saEmail = "$saName@$ProjectId.iam.gserviceaccount.com"
Write-Host "`n[2/7] Ensuring Runtime Service Account ($saEmail)..." -ForegroundColor Yellow
$existingSa = gcloud iam service-accounts list --project=$ProjectId --filter="email:$saEmail" --format="value(email)"
if (-not $existingSa) {
  gcloud iam service-accounts create $saName `
    --display-name="VQC Cloud Run Runtime Service Account" `
    --project=$ProjectId
}

# 3. Bind Project-Level Least-Privilege Roles (Firestore + Vertex AI + Self Token Creator)
Write-Host "`n[3/7] Binding Least-Privilege IAM Roles for $saEmail..." -ForegroundColor Yellow
gcloud projects add-iam-policy-binding $ProjectId `
  --member="serviceAccount:$saEmail" `
  --role="roles/datastore.user" `
  --condition=None | Out-Null

gcloud projects add-iam-policy-binding $ProjectId `
  --member="serviceAccount:$saEmail" `
  --role="roles/aiplatform.user" `
  --condition=None | Out-Null

gcloud iam service-accounts add-iam-policy-binding $saEmail `
  --member="serviceAccount:$saEmail" `
  --role="roles/iam.serviceAccountTokenCreator" `
  --project=$ProjectId | Out-Null

# 4. Provision Private GCS Bucket with Uniform Bucket-Level Access & CORS
Write-Host "`n[4/7] Provisioning Private GCS Bucket gs://$BucketName..." -ForegroundColor Yellow
$bucketExists = $true
try {
  gcloud storage buckets describe "gs://$BucketName" --project=$ProjectId | Out-Null
} catch {
  $bucketExists = $false
}

if (-not $bucketExists) {
  gcloud storage buckets create "gs://$BucketName" `
    --project=$ProjectId `
    --location=$Region `
    --uniform-bucket-level-access `
    --public-access-prevention
} else {
  gcloud storage buckets update "gs://$BucketName" `
    --uniform-bucket-level-access `
    --public-access-prevention
}

gcloud storage buckets update "gs://$BucketName" --cors-file="cors.json"

# 5. Grant Bucket-Level IAM to Runtime SA and Vertex AI Service Agent
Write-Host "`n[5/7] Granting Bucket IAM to Runtime SA and Vertex AI Service Agent..." -ForegroundColor Yellow
gcloud storage buckets add-iam-policy-binding "gs://$BucketName" `
  --member="serviceAccount:$saEmail" `
  --role="roles/storage.objectUser" | Out-Null

gcloud storage buckets add-iam-policy-binding "gs://$BucketName" `
  --member="serviceAccount:$saEmail" `
  --role="roles/storage.legacyBucketReader" | Out-Null

# Ensure Vertex AI Service Agent exists and can read private gs:// objects
gcloud beta services identity create --service=aiplatform.googleapis.com --project=$ProjectId | Out-Null
$projectNumber = gcloud projects describe $ProjectId --format="value(projectNumber)"
$vertexAgent = "service-$projectNumber@gcp-sa-aiplatform.iam.gserviceaccount.com"

gcloud storage buckets add-iam-policy-binding "gs://$BucketName" `
  --member="serviceAccount:$vertexAgent" `
  --role="roles/storage.objectViewer" | Out-Null

# 6. Provision Native Mode Firestore Database
Write-Host "`n[6/7] Ensuring Cloud Firestore Native Database..." -ForegroundColor Yellow
$dbList = gcloud firestore databases list --project=$ProjectId --format="value(name)"
if (-not ($dbList -match "\(default\)")) {
  gcloud firestore databases create `
    --project=$ProjectId `
    --location=$FirestoreLocation `
    --type=firestore-native
}

# 7. Ensure Artifact Registry Repository
Write-Host "`n[7/7] Ensuring Artifact Registry Repository (vqc-containers)..." -ForegroundColor Yellow
$repoExists = $true
try {
  gcloud artifacts repositories describe vqc-containers --location=$Region --project=$ProjectId | Out-Null
} catch {
  $repoExists = $false
}

if (-not $repoExists) {
  gcloud artifacts repositories create vqc-containers `
    --repository-format=docker `
    --location=$Region `
    --description="VQC Application and FFmpeg Worker Containers" `
    --project=$ProjectId
}

Write-Host "`n=== Provisioning Complete! ===" -ForegroundColor Green
Write-Host "Runtime SA       : $saEmail"
Write-Host "Vertex AI Agent  : $vertexAgent (granted storage.objectViewer on gs://$BucketName)"
Write-Host "GCS Film Bucket  : gs://$BucketName"
