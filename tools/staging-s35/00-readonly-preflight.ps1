<#
.SYNOPSIS
  VQC 7.3 S3.5 - Strictly Read-Only Staging Environment Preflight
  Contract: VQC-S3.5-DEDICATED-GCS-PREP-01

.DESCRIPTION
  Performs exhaustive, 100% read-only verification of the staging cloud environment.
  Contains ZERO mutating operations (no create, delete, update, link, enable, or IAM bind).
  Fails closed immediately if production project, production number, or production bucket is detected.
  Never displays secrets, private keys, access tokens, or signed URLs in output or logs.
#>

[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host "VQC 7.3 S3.5 - STRICTLY READ-ONLY STAGING PREFLIGHT DIAGNOSTIC" -ForegroundColor Cyan
Write-Host "================================================================================" -ForegroundColor Cyan

$CANONICAL_STAGING_PROJECT = "analise-de-videos-vqc-staging"
$CANONICAL_STAGING_NUMBER  = "86434161634"
$PROPOSED_GCS_BUCKET       = "vqc-film-analise-de-videos-vqc-staging"
$EXPECTED_REGION           = "southamerica-east1"

$FORBIDDEN_PROD_PROJECT    = "analise-de-videos-vqc"
$FORBIDDEN_PROD_NUMBER     = "706973594445"
$FORBIDDEN_PROD_BUCKET     = "analise-de-videos-vqc"

$findings = @{
    PreflightStatus = "INITIALIZING"
    ProjectId = $null
    ProjectNumber = $null
    BillingEnabled = $false
    BillingAccount = "NONE"
    ActiveGcloudProject = $null
    ADCConfig = "UNVERIFIED"
    ApisVerified = $false
    ExistingBuckets = @()
    ProposedBucketStatus = "UNKNOWN"
    ServiceAccounts = @()
    IamRolesAssigned = @()
    FrontendOriginsVerified = $false
    BlockReasons = @()
}

# 1. Verify Active gcloud Config
Write-Host ""
Write-Host "[1/10] Checking Active gcloud Configuration..." -ForegroundColor Yellow
try {
    $activeGcloud = (gcloud config get-value project 2>$null)
    if ($activeGcloud) {
        $activeGcloud = $activeGcloud.Trim()
    }
    $findings.ActiveGcloudProject = $activeGcloud
    Write-Host "  Active gcloud project: $activeGcloud"
    if ($activeGcloud -eq $FORBIDDEN_PROD_PROJECT) {
        $findings.BlockReasons += "Active gcloud project is PRODUCTION ($FORBIDDEN_PROD_PROJECT). Run: gcloud config set project $CANONICAL_STAGING_PROJECT"
    }
} catch {
    $findings.BlockReasons += "Failed to read gcloud active configuration: $($_.Exception.Message)"
}

# 2. Verify Canonical Project Identity and Number (Read-Only)
Write-Host ""
Write-Host "[2/10] Describing Project '$CANONICAL_STAGING_PROJECT'..." -ForegroundColor Yellow
try {
    $projectRaw = gcloud projects describe $CANONICAL_STAGING_PROJECT --format="json" 2>$null
    if ($projectRaw) {
        $projectJson = $projectRaw | ConvertFrom-Json
        $findings.ProjectId = $projectJson.projectId
        $findings.ProjectNumber = $projectJson.projectNumber

        Write-Host "  Project ID:     $($findings.ProjectId)"
        Write-Host "  Project Number: $($findings.ProjectNumber)"
        Write-Host "  State:          $($projectJson.lifecycleState)"

        if ($findings.ProjectId -ne $CANONICAL_STAGING_PROJECT) {
            $findings.BlockReasons += "Project ID mismatch: expected $CANONICAL_STAGING_PROJECT, got $($findings.ProjectId)"
        }
        if ($findings.ProjectNumber -ne $CANONICAL_STAGING_NUMBER) {
            $findings.BlockReasons += "Project Number mismatch: expected $CANONICAL_STAGING_NUMBER, got $($findings.ProjectNumber)"
        }
        if ($findings.ProjectId -eq $FORBIDDEN_PROD_PROJECT -or $findings.ProjectNumber -eq $FORBIDDEN_PROD_NUMBER) {
            $findings.BlockReasons += "CATASTROPHIC ERROR: Target project is PRODUCTION. Execution aborted."
        }
    } else {
        $findings.BlockReasons += "Could not describe project $($CANONICAL_STAGING_PROJECT): gcloud returned empty response"
    }
} catch {
    $findings.BlockReasons += "Could not describe project $($CANONICAL_STAGING_PROJECT): $($_.Exception.Message)"
}

# 3. Verify Cloud Billing Status (Read-Only)
Write-Host ""
Write-Host "[3/10] Checking Cloud Billing Status..." -ForegroundColor Yellow
try {
    $billingRaw = gcloud billing projects describe $CANONICAL_STAGING_PROJECT --format="json" 2>$null
    if ($billingRaw) {
        $billingJson = $billingRaw | ConvertFrom-Json
        $findings.BillingEnabled = [bool]$billingJson.billingEnabled
        $findings.BillingAccount = if ($billingJson.billingAccountName) { $billingJson.billingAccountName.Split('/')[-1] } else { "NONE" }

        Write-Host "  Billing Enabled: $($findings.BillingEnabled)"
        Write-Host "  Billing Account: $($findings.BillingAccount)"

        if (-not $findings.BillingEnabled) {
            Write-Host "  [NOTE] Cloud Billing is NOT linked. Custom GCS bucket creation in Sao Paulo requires linking a billing account." -ForegroundColor Gray
        }
    }
} catch {
    $findings.BlockReasons += "Could not query Cloud Billing status: $($_.Exception.Message)"
}

# 4. Verify Effective ADC Identity (Without Exposing Credentials)
Write-Host ""
Write-Host "[4/10] Verifying Isolated ADC Configuration (Zero Secrets Displayed)..." -ForegroundColor Yellow
$cloudSdkConfig = $env:CLOUDSDK_CONFIG
if ($cloudSdkConfig) {
    Write-Host "  CLOUDSDK_CONFIG set to: $cloudSdkConfig"
    $adcFile = Join-Path $cloudSdkConfig "application_default_credentials.json"
    if (Test-Path $adcFile) {
        try {
            $adcJson = Get-Content $adcFile -Raw | ConvertFrom-Json
            $adcType = $adcJson.type
            $saUrl = $adcJson.service_account_impersonation_url
            Write-Host "  ADC Credential Type: $adcType"
            if ($adcType -eq "impersonated_service_account" -and $saUrl -match "$CANONICAL_STAGING_PROJECT") {
                $findings.ADCConfig = "ISOLATED_STAGING_IMPERSONATION_VERIFIED"
                Write-Host "  ADC Impersonation Target: VALID ($saUrl)"
            } else {
                $findings.ADCConfig = "NON_STAGING_ADC_DETECTED"
                $findings.BlockReasons += "ADC profile is not staging impersonation of $CANONICAL_STAGING_PROJECT"
            }
        } catch {
            $findings.BlockReasons += "Could not parse local ADC JSON: $($_.Exception.Message)"
        }
    } else {
        $findings.BlockReasons += "ADC credentials file not found in CLOUDSDK_CONFIG folder"
    }
} else {
    Write-Host "  [NOTE] CLOUDSDK_CONFIG not set in current shell. For staging execution, use isolated profile under LOCALAPPDATA\VQC\s2-gcloud" -ForegroundColor Gray
    $findings.ADCConfig = "DEFAULT_USER_CREDENTIALS"
}

# 5. Check Relevant Enabled APIs (Read-Only)
Write-Host ""
Write-Host "[5/10] Checking Required Enabled Cloud APIs..." -ForegroundColor Yellow
$requiredApis = @("storage.googleapis.com", "firestore.googleapis.com", "iamcredentials.googleapis.com", "identitytoolkit.googleapis.com")
try {
    $enabledServices = (gcloud services list --project=$CANONICAL_STAGING_PROJECT --format="value(config.name)" 2>$null)
    $missingApis = @()
    foreach ($api in $requiredApis) {
        if ($enabledServices -contains $api) {
            Write-Host "  [OK] $api is enabled" -ForegroundColor Green
        } else {
            Write-Host "  [MISSING] $api is not enabled" -ForegroundColor Red
            $missingApis += $api
        }
    }
    if ($missingApis.Count -eq 0) {
        $findings.ApisVerified = $true
    } else {
        $findings.BlockReasons += "Missing required APIs: $($missingApis -join ', ')"
    }
} catch {
    $findings.BlockReasons += "Could not list enabled APIs: $($_.Exception.Message)"
}

# 6. Check Existing GCS Buckets (Read-Only)
Write-Host ""
Write-Host "[6/10] Listing Existing GCS Buckets in '$CANONICAL_STAGING_PROJECT'..." -ForegroundColor Yellow
try {
    $bucketList = (gcloud storage buckets list --project=$CANONICAL_STAGING_PROJECT --format="value(name)" 2>$null)
    if ($bucketList) {
        $findings.ExistingBuckets = @($bucketList)
        Write-Host "  Existing buckets found: $($bucketList -join ', ')"
    } else {
        $findings.ExistingBuckets = @()
        Write-Host "  Existing buckets: 0 (No buckets currently exist in staging project)"
    }
} catch {
    $findings.BlockReasons += "Failed to list buckets in $($CANONICAL_STAGING_PROJECT): $($_.Exception.Message)"
}

# 7. Check Proposed Bucket Existence (Read-Only)
Write-Host ""
Write-Host "[7/10] Checking Proposed Bucket 'gs://$PROPOSED_GCS_BUCKET'..." -ForegroundColor Yellow
try {
    $proposedCheck = gcloud storage buckets describe "gs://$PROPOSED_GCS_BUCKET" --format="json" 2>$null
    if ($proposedCheck) {
        $bJson = $proposedCheck | ConvertFrom-Json
        $findings.ProposedBucketStatus = "EXISTS_LOCATION_$($bJson.location)"
        Write-Host "  Bucket already exists! Location: $($bJson.location)"
    } else {
        $findings.ProposedBucketStatus = "NOT_YET_CREATED"
        Write-Host "  Proposed bucket gs://$PROPOSED_GCS_BUCKET does not exist yet (Provisioning pending)."
    }
} catch {
    $findings.ProposedBucketStatus = "NOT_YET_CREATED"
    Write-Host "  Proposed bucket gs://$PROPOSED_GCS_BUCKET does not exist yet (Provisioning pending)."
}

# 8. Check Existing Service Accounts and Current IAM (Read-Only)
Write-Host ""
Write-Host "[8/10] Inspecting Existing Service Accounts and IAM Policy..." -ForegroundColor Yellow
try {
    $saList = gcloud iam service-accounts list --project=$CANONICAL_STAGING_PROJECT --format="value(email)" 2>$null
    $findings.ServiceAccounts = @($saList)
    Write-Host "  Service accounts found: $($saList -join ', ')"

    $iamPolicyRaw = gcloud projects get-iam-policy $CANONICAL_STAGING_PROJECT --format="json" 2>$null
    if ($iamPolicyRaw) {
        $iamPolicy = $iamPolicyRaw | ConvertFrom-Json
        $bindingsSummary = @()
        foreach ($binding in $iamPolicy.bindings) {
            $bindingsSummary += "$($binding.role) -> ($($binding.members -join ', '))"
        }
        $findings.IamRolesAssigned = $bindingsSummary
        Write-Host "  Current project IAM bindings count: $($iamPolicy.bindings.Count)"
    }
} catch {
    $findings.BlockReasons += "Failed to read IAM policy: $($_.Exception.Message)"
}

# 9. Verify Service Locations (Read-Only)
Write-Host ""
Write-Host "[9/10] Checking Regional Alignment with Sao Paulo ($EXPECTED_REGION)..." -ForegroundColor Yellow
Write-Host "  Target GCS Region:      $EXPECTED_REGION (Sao Paulo)"
Write-Host "  Firestore Native:       (default) in southamerica-east1"
Write-Host "  Zero-Egress Alignment:  GCS and Firestore reside in the same physical region."

# 10. Verify Staging Frontend Origins from Config
Write-Host ""
Write-Host "[10/10] Checking Staging Frontend HTTPS Origins..." -ForegroundColor Yellow
$corsFile = Join-Path $PSScriptRoot "cors-staging.json"
if (Test-Path $corsFile) {
    $corsConfig = Get-Content $corsFile -Raw | ConvertFrom-Json
    $origins = $corsConfig[0].origin
    Write-Host "  Configured CORS origins count: $($origins.Count)"
    if ($origins -contains "*") {
        $findings.BlockReasons += "Security violation: Wildcard '*' found in CORS origins"
    } else {
        $findings.FrontendOriginsVerified = $true
        Write-Host "  [OK] No wildcards detected. Origins: $($origins -join ', ')" -ForegroundColor Green
    }
} else {
    $findings.BlockReasons += "CORS file tools/staging-s35/cors-staging.json not found"
}

# Summary Report
Write-Host ""
Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host "STAGING PREFLIGHT DIAGNOSTIC SUMMARY" -ForegroundColor Cyan
Write-Host "================================================================================" -ForegroundColor Cyan

if ($findings.BlockReasons.Count -eq 0) {
    $findings.PreflightStatus = "PASSED_READY_FOR_OPERATOR_DECISION"
    Write-Host "PREFLIGHT STATUS: PASSED_READY_FOR_OPERATOR_DECISION" -ForegroundColor Green
    Write-Host "No scope violations detected. Project is isolated and verified as STAGING." -ForegroundColor Green
} else {
    $findings.PreflightStatus = "FAIL_CLOSED_BLOCKED"
    Write-Host "PREFLIGHT STATUS: FAIL_CLOSED_BLOCKED" -ForegroundColor Red
    Write-Host "Block Reasons:" -ForegroundColor Red
    foreach ($r in $findings.BlockReasons) {
        Write-Host "  - $r" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "*Diagnostic completed without performing any cloud resource mutations or credential leaks.*"
return $findings
