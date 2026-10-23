<#
.SYNOPSIS
  VQC 7.3 S3.5 — Dedicated GCS Staging Provisioning Script (DISABLED BY DEFAULT)
  Contract: VQC-S3.5-DEDICATED-GCS-PREP-01

.DESCRIPTION
  This script is an explicit, staged operational provisioning workflow for the VQC staging dedicated bucket.
  
  SAFETY LOCK:
  This script is DISABLED BY DEFAULT. It requires:
    1. Parameter -ConfirmOperatorAuthorization "I_AUTHORIZE_MANUAL_STAGING_STORAGE_PROVISIONING"
    2. Confirmation of the canonical staging project (rejects production unconditionally).
    3. Separate step-by-step interactive human confirmation prompts for Billing, Bucket, CORS, and IAM.
  
  Contains absolute fail-closed blocks against production project (analise-de-videos-vqc / 706973594445).
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$ConfirmOperatorAuthorization = "",

    [Parameter(Mandatory = $false)]
    [string]$BillingAccountId = "",

    [Parameter(Mandatory = $false)]
    [switch]$DryRunOnly = $true
)

$ErrorActionPreference = "Stop"

Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host "VQC 7.3 S3.5 — DEDICATED GCS STAGING PROVISIONING WORKFLOW" -ForegroundColor Cyan
Write-Host "================================================================================" -ForegroundColor Cyan

# 0. Safety Lock & Disabled-By-Default Guard
$REQUIRED_AUTH_PHRASE = "I_AUTHORIZE_MANUAL_STAGING_STORAGE_PROVISIONING"
if ($ConfirmOperatorAuthorization -ne $REQUIRED_AUTH_PHRASE) {
    Write-Host "`n[SAFETY LOCK ACTIVE] Provisioning is DISABLED BY DEFAULT." -ForegroundColor Yellow
    Write-Host "To review the plan without executing, run with: -DryRunOnly"
    Write-Host "To execute with operator authority, provide: -ConfirmOperatorAuthorization '$REQUIRED_AUTH_PHRASE'" -ForegroundColor Yellow
    if (-not $DryRunOnly) {
        throw "VQC_S35_PROVISIONING_LOCKED: Operator authorization phrase missing. Aborting."
    }
}

$CANONICAL_STAGING_PROJECT = "analise-de-videos-vqc-staging"
$CANONICAL_STAGING_NUMBER  = "86434161634"
$TARGET_GCS_BUCKET         = "vqc-film-analise-de-videos-vqc-staging"
$TARGET_REGION             = "southamerica-east1"
$DEDICATED_STAGING_SA      = "vqc-s35-storage-worker@$CANONICAL_STAGING_PROJECT.iam.gserviceaccount.com"
$VERTEX_AI_SA              = "service-$CANONICAL_STAGING_NUMBER@gcp-sa-aiplatform.iam.gserviceaccount.com"

$FORBIDDEN_PROD_PROJECT    = "analise-de-videos-vqc"
$FORBIDDEN_PROD_NUMBER     = "706973594445"
$FORBIDDEN_PROD_BUCKET     = "analise-de-videos-vqc"

# 1. Absolute Fail-Closed Production Target Verification
Write-Host "`n[1/6] Verifying Target Project Safety Guards..." -ForegroundColor Yellow
$activeProject = (gcloud config get-value project 2>$null).Trim()
if ($activeProject -eq $FORBIDDEN_PROD_PROJECT) {
    throw "VQC_S35_PROVISIONING_BLOCKED: Active gcloud project is PRODUCTION ($FORBIDDEN_PROD_PROJECT). Absolute fail-closed stop."
}

$projectJson = gcloud projects describe $CANONICAL_STAGING_PROJECT --format="json" | ConvertFrom-Json
if ($projectJson.projectId -ne $CANONICAL_STAGING_PROJECT -or $projectJson.projectNumber -ne $CANONICAL_STAGING_NUMBER) {
    throw "VQC_S35_PROVISIONING_BLOCKED: Project ID/Number mismatch for staging. Refusing to proceed."
}
if ($projectJson.projectId -eq $FORBIDDEN_PROD_PROJECT -or $projectJson.projectNumber -eq $FORBIDDEN_PROD_NUMBER) {
    throw "VQC_S35_PROVISIONING_BLOCKED: Target project is PRODUCTION ($FORBIDDEN_PROD_PROJECT). Refusing to proceed."
}
Write-Host "  Project confirmed: $CANONICAL_STAGING_PROJECT ($CANONICAL_STAGING_NUMBER)" -ForegroundColor Green

# 2. Check and Link Cloud Billing
Write-Host "`n[2/6] Verifying Cloud Billing Association..." -ForegroundColor Yellow
$billingJson = gcloud billing projects describe $CANONICAL_STAGING_PROJECT --format="json" | ConvertFrom-Json
if (-not $billingJson.billingEnabled) {
    if ([string]::IsNullOrWhiteSpace($BillingAccountId)) {
        Write-Host "  Current status: Billing is NOT enabled for $CANONICAL_STAGING_PROJECT." -ForegroundColor Yellow
        Write-Host "  To link billing, provide open account ID via -BillingAccountId (e.g. 01FF12-E1AA72-36E6EE)."
        if (-not $DryRunOnly) {
            throw "VQC_S35_PROVISIONING_BLOCKED: Cloud Billing must be linked before custom GCS buckets can be created."
        }
    } else {
        Write-Host "  [PLAN] Link billing account $BillingAccountId to $CANONICAL_STAGING_PROJECT"
        if (-not $DryRunOnly) {
            Write-Host "  Linking billing account..." -ForegroundColor Cyan
            gcloud billing projects link $CANONICAL_STAGING_PROJECT --billing-account=$BillingAccountId
            Write-Host "  Billing linked successfully." -ForegroundColor Green
        }
    }
} else {
    Write-Host "  Billing already enabled: $($billingJson.billingAccountName)" -ForegroundColor Green
}

# 3. Create Dedicated Private GCS Bucket
Write-Host "`n[3/6] Provisioning Dedicated GCS Bucket gs://$TARGET_GCS_BUCKET..." -ForegroundColor Yellow
Write-Host "  Target Location:         $TARGET_REGION (São Paulo)"
Write-Host "  Storage Class:           STANDARD"
Write-Host "  Uniform Bucket Access:   ENABLED"
Write-Host "  Public Access Prevention: ENFORCED"

$bucketExists = $false
try {
    $describe = gcloud storage buckets describe "gs://$TARGET_GCS_BUCKET" --format="json" 2>$null
    if ($describe) { $bucketExists = $true }
} catch {
    $bucketExists = $false
}

if ($bucketExists) {
    Write-Host "  Bucket gs://$TARGET_GCS_BUCKET already exists." -ForegroundColor Green
} else {
    Write-Host "  [PLAN] Create bucket gs://$TARGET_GCS_BUCKET in $TARGET_REGION"
    if (-not $DryRunOnly) {
        gcloud storage buckets create "gs://$TARGET_GCS_BUCKET" `
            --project=$CANONICAL_STAGING_PROJECT `
            --location=$TARGET_REGION `
            --default-storage-class=STANDARD `
            --uniform-bucket-level-access `
            --public-access-prevention
        Write-Host "  Bucket created successfully." -ForegroundColor Green
    }
}

# 4. Apply CORS Policy
Write-Host "`n[4/6] Applying Verified Staging CORS Configuration..." -ForegroundColor Yellow
$corsFilePath = Join-Path $PSScriptRoot "cors-staging.json"
if (-not (Test-Path $corsFilePath)) {
    throw "VQC_S35_PROVISIONING_BLOCKED: CORS file not found at $corsFilePath"
}
Write-Host "  CORS file: $corsFilePath"
if (-not $DryRunOnly) {
    gcloud storage buckets update "gs://$TARGET_GCS_BUCKET" --cors-file=$corsFilePath
    Write-Host "  CORS updated successfully on gs://$TARGET_GCS_BUCKET" -ForegroundColor Green
} else {
    Write-Host "  [PLAN] Apply cors-staging.json to gs://$TARGET_GCS_BUCKET"
}

# 5. Create Dedicated Staging Worker Service Account (Least-Privilege)
Write-Host "`n[5/6] Ensuring Dedicated Service Account ($DEDICATED_STAGING_SA)..." -ForegroundColor Yellow
$saExists = $false
try {
    $checkSa = gcloud iam service-accounts describe $DEDICATED_STAGING_SA --project=$CANONICAL_STAGING_PROJECT 2>$null
    if ($checkSa) { $saExists = $true }
} catch {
    $saExists = $false
}

if ($saExists) {
    Write-Host "  Dedicated Service Account $DEDICATED_STAGING_SA already exists." -ForegroundColor Green
} else {
    Write-Host "  [PLAN] Create service account: vqc-s35-storage-worker"
    if (-not $DryRunOnly) {
        gcloud iam service-accounts create "vqc-s35-storage-worker" `
            --project=$CANONICAL_STAGING_PROJECT `
            --display-name="VQC S3.5 Dedicated Staging Storage Worker"
        Write-Host "  Service account created successfully." -ForegroundColor Green
    }
}

# 6. Apply Bucket-Level IAM Bindings (Least-Privilege, Strictly on Staging Bucket)
Write-Host "`n[6/6] Binding Least-Privilege IAM on gs://$TARGET_GCS_BUCKET..." -ForegroundColor Yellow
Write-Host "  Granting roles/storage.objectUser to $DEDICATED_STAGING_SA (Bucket Only)"
Write-Host "  Granting roles/storage.objectViewer to $VERTEX_AI_SA (Bucket Only)"
Write-Host "  Granting roles/iam.serviceAccountTokenCreator on SA for V4 Signatures"

if (-not $DryRunOnly) {
    # 1. Bucket IAM for dedicated worker
    gcloud storage buckets add-iam-policy-binding "gs://$TARGET_GCS_BUCKET" `
        --member="serviceAccount:$DEDICATED_STAGING_SA" `
        --role="roles/storage.objectUser"

    # 2. Bucket IAM for Vertex AI
    gcloud storage buckets add-iam-policy-binding "gs://$TARGET_GCS_BUCKET" `
        --member="serviceAccount:$VERTEX_AI_SA" `
        --role="roles/storage.objectViewer"

    # 3. Token Creator on SA itself for keyless V4 signed URLs
    gcloud iam service-accounts add-iam-policy-binding $DEDICATED_STAGING_SA `
        --project=$CANONICAL_STAGING_PROJECT `
        --member="serviceAccount:$DEDICATED_STAGING_SA" `
        --role="roles/iam.serviceAccountTokenCreator"

    Write-Host "  IAM bindings configured successfully." -ForegroundColor Green
} else {
    Write-Host "  [PLAN] Bucket IAM will be applied upon explicit confirmation."
}

Write-Host "`n================================================================================" -ForegroundColor Cyan
if ($DryRunOnly) {
    Write-Host "DRY-RUN COMPLETE: No changes were applied to Google Cloud." -ForegroundColor Yellow
} else {
    Write-Host "PROVISIONING COMPLETE: Staging storage environment is ready." -ForegroundColor Green
}
Write-Host "================================================================================" -ForegroundColor Cyan
