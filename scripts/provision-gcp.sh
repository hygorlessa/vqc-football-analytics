#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${1:?Usage: ./scripts/provision-gcp.sh <PROJECT_ID> [REGION] [BUCKET_NAME]}"
REGION="${2:-us-central1}"
BUCKET_NAME="${3:-${PROJECT_ID}}"
FIRESTORE_LOCATION="${FIRESTORE_LOCATION:-us-central1}"
SERVICE_NAME="vqc-app"
SA_NAME="vqc-runtime-sa"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

echo "=== VQC v6.2 Google Cloud Provisioning ==="
echo "Project ID   : ${PROJECT_ID}"
echo "Service Name : ${SERVICE_NAME}"
echo "Region       : ${REGION}"
echo "GCS Bucket   : gs://${BUCKET_NAME}"

if [[ "$PROJECT_ID" == "analise-de-videos-vqc-staging" ]]; then
  echo "VQC S0: staging Spark provisioning is blocked until separate budget and billing approval" >&2
  exit 2
fi
if [[ "${VQC_AUTHORIZE_CLOUD_PROVISIONING:-}" != "YES" ]]; then
  echo "VQC S0: set VQC_AUTHORIZE_CLOUD_PROVISIONING=YES only after explicit operator approval" >&2
  exit 2
fi
gcloud config set project "${PROJECT_ID}"

echo "[1/7] Enabling required Google Cloud APIs..."
gcloud services enable \
  run.googleapis.com \
  storage.googleapis.com \
  firestore.googleapis.com \
  aiplatform.googleapis.com \
  identitytoolkit.googleapis.com \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  --project="${PROJECT_ID}"

echo "[2/7] Ensuring Least-Privilege Runtime Service Account (${SA_EMAIL})..."
if ! gcloud iam service-accounts describe "${SA_EMAIL}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud iam service-accounts create "${SA_NAME}" \
    --display-name="VQC Cloud Run Runtime Service Account" \
    --project="${PROJECT_ID}"
fi

echo "[3/7] Binding Project-Level IAM Roles..."
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/datastore.user" \
  --condition=None >/dev/null

gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/aiplatform.user" \
  --condition=None >/dev/null

gcloud iam service-accounts add-iam-policy-binding "${SA_EMAIL}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/iam.serviceAccountTokenCreator" \
  --project="${PROJECT_ID}" >/dev/null

echo "[4/7] Provisioning Private GCS Bucket gs://${BUCKET_NAME}..."
if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET_NAME}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --uniform-bucket-level-access \
    --public-access-prevention
else
  gcloud storage buckets update "gs://${BUCKET_NAME}" \
    --uniform-bucket-level-access \
    --public-access-prevention
fi

gcloud storage buckets update "gs://${BUCKET_NAME}" --cors-file="cors.json"

echo "[5/7] Granting Bucket IAM to Runtime SA and Vertex AI Service Agent..."
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/storage.objectUser" >/dev/null

gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/storage.legacyBucketReader" >/dev/null

gcloud beta services identity create --service=aiplatform.googleapis.com --project="${PROJECT_ID}" >/dev/null || true
PROJECT_NUMBER=$(gcloud projects describe "${PROJECT_ID}" --format="value(projectNumber)")
VERTEX_AGENT="service-${PROJECT_NUMBER}@gcp-sa-aiplatform.iam.gserviceaccount.com"

gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${VERTEX_AGENT}" \
  --role="roles/storage.objectViewer" >/dev/null

echo "[6/7] Ensuring Cloud Firestore Native Database..."
if ! gcloud firestore databases list --project="${PROJECT_ID}" --format="value(name)" | grep -q "(default)"; then
  gcloud firestore databases create \
    --project="${PROJECT_ID}" \
    --location="${FIRESTORE_LOCATION}" \
    --type=firestore-native
fi

echo "[7/7] Ensuring Artifact Registry Repository..."
if ! gcloud artifacts repositories describe vqc-containers --location="${REGION}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud artifacts repositories create vqc-containers \
    --repository-format=docker \
    --location="${REGION}" \
    --description="VQC Application and FFmpeg Worker Containers" \
    --project="${PROJECT_ID}"
fi

echo "=== Provisioning Complete ==="
echo "Runtime SA      : ${SA_EMAIL}"
echo "Vertex AI Agent : ${VERTEX_AGENT}"
echo "GCS Bucket      : gs://${BUCKET_NAME}"
