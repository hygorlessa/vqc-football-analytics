<#
.SYNOPSIS
  Read-only preflight by default; opt-in staging-only Cloud Run config update.
.DESCRIPTION
  Requires already deployed SHA-pinned VQC code, a pre-provisioned and
  operator-pinned Firestore policy/ledger and independently confirmed Billing.
  NEVER creates funds, credits, policy documents, keys or a new service.
  NEVER targets production or initiates a paid Vertex call.
.EXAMPLE
  .\ops\staging\enable-capped-vertex.ps1 -ExpectedCommitSha "<40-hex-SHA>" -ApprovedCapCents <integer-cents> -PolicySha256 "<64-hex-SHA>"
.EXAMPLE
  .\ops\staging\enable-capped-vertex.ps1 -ExpectedCommitSha "<40-hex-SHA>" -ApprovedCapCents <integer-cents> -PolicySha256 "<64-hex-SHA>" -Apply -BillingConfirmation "STAGING_BILLING_AND_CAP_VERIFIED"
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)]
  [ValidatePattern('^[a-f0-9]{40}$')][string]$ExpectedCommitSha,
  [Parameter(Mandatory=$true)]
  [ValidateRange(1,10000000000)][long]$ApprovedCapCents,
  [Parameter(Mandatory=$true)]
  [ValidatePattern('^[a-f0-9]{64}$')][string]$PolicySha256,
  [switch]$Apply,
  [string]$BillingConfirmation=''
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$project='analise-de-videos-vqc-staging'
$number='86434161634'
$region='us-central1'
$serviceName='vqc-app'
$expectedRuntimeSa="vqc-runtime-sa@$project.iam.gserviceaccount.com"
if($Apply -and $BillingConfirmation -cne 'STAGING_BILLING_AND_CAP_VERIFIED'){
  throw 'VQC_STAGING_BILLING_CONFIRMATION_REQUIRED: Verify the monthly gross cap and billing credits before opting in.'
}
if(!(Get-Command gcloud -ErrorAction SilentlyContinue)){
  throw 'VQC_GCLOUD_NOT_AVAILABLE'
}
if(!(Get-Command node -ErrorAction SilentlyContinue)){
  throw 'VQC_NODE_NOT_AVAILABLE'
}
function Run-Gcloud([string[]]$CliArgs){
  $response=(& gcloud @CliArgs 2>&1 | Out-String)
  if($LASTEXITCODE -ne 0){throw "VQC_GCLOUD_PREFLIGHT_FAILED: $($CliArgs[0..1] -join ' ')"}
  return $response.Trim()
}
$active=Run-Gcloud -CliArgs @('config','get-value','project')
if($active -cne $project) {
  throw 'VQC_STAGING_PROJECT_NOT_ACTIVE: Select staging, not production.'
}
$actualNumber=Run-Gcloud -CliArgs @('projects','describe',$project,'--format=value(projectNumber)')
if($actualNumber -cne $number){throw 'VQC_STAGING_PROJECT_NUMBER_MISMATCH'}
$billing=Run-Gcloud -CliArgs @('billing','projects','describe',$project,'--format=json') |
  ConvertFrom-Json
if($billing.billingEnabled -ne $true){
  throw 'VQC_STAGING_BILLING_NOT_ENABLED_OR_NOT_VERIFIED'
}
$service=Run-Gcloud -CliArgs @('run','services','describe',$serviceName,
  "--region=$region","--project=$project",'--format=json') | ConvertFrom-Json
$revision=$service.spec.template.spec
if(!$revision -or !$revision.containers -or !$revision.containers[0]){
  throw 'VQC_STAGING_DEPLOYED_REVISION_UNAVAILABLE'
}
$image=[string]$revision.containers[0].image
# No floating :latest, unpinned digest, different commit or guessed branch.
if($image -notmatch (':' + [regex]::Escape($ExpectedCommitSha) + '($|@)')){
  throw 'VQC_STAGING_RUNNING_IMAGE_SHA_MISMATCH: Deploy and review the exact candidate first.'
}
$runtimeSa=[string]$revision.serviceAccountName
if($runtimeSa -cne $expectedRuntimeSa){
  throw 'VQC_STAGING_RUNTIME_SERVICE_ACCOUNT_MISMATCH'
}
function Existing-Env([string]$key){
  foreach($entry in @($revision.containers[0].env)){
    if($null -ne $entry -and $entry.name -ceq $key){return [string]$entry.value}
  }
  return ''
}
if((Existing-Env 'VQC_ENVIRONMENT') -cne 'staging' -or
   (Existing-Env 'GCP_PROJECT_ID') -cne $project -or
   (Existing-Env 'GCP_PROJECT_NUMBER') -cne $number){
  throw 'VQC_STAGING_DEPLOYED_ENVIRONMENT_IDENTITY_MISMATCH'
}
$root=(Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$tsx=Join-Path $root 'node_modules\.bin\tsx.cmd'
if(!(Test-Path $tsx)){throw 'VQC_DEPENDENCIES_MISSING: Run npm ci on the reviewed branch first.'}
# Read two pre-existing Firestore docs and verify operator pin and cap.
# No policy/ledger writes, Vertex inference or auto-provisioning.
$env:VQC_ENVIRONMENT='staging'
$env:GCP_PROJECT_ID=$project
$env:GOOGLE_CLOUD_PROJECT=$project
$env:GCP_PROJECT_NUMBER=$number
$env:FIRESTORE_EMULATOR_HOST=''
$env:FIREBASE_AUTH_EMULATOR_HOST=''
Push-Location $root
try {
  & $tsx 'tools/staging-vertex-activation/verify-pinned-staging-finance.ts' $ApprovedCapCents $PolicySha256
  if($LASTEXITCODE -ne 0){throw 'VQC_STAGING_FINANCE_READONLY_PREFLIGHT_FAILED'}
}finally{
  Pop-Location
}
Write-Output 'VQC_STAGING_VERTEX_PREFLIGHT_PASS: image, SA, project, billing enabled, pinned policy and ledger checked.'
if(!$Apply){
  Write-Output 'CHECK_ONLY: No Cloud Run settings were changed. Use -Apply only after verified Cloud Billing and budget.'
  exit 0
}
# Update only four reviewed variables; never --set-env-vars.
$envUpdate=@(
  'VQC_VERTEX_PAID_ADMISSION=AUTHORIZED_STAGING_ONLY',
  'VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS=AUTHORIZED_STAGING_WITHIN_HARD_CAP',
  "VQC_VERTEX_MONTHLY_HARD_CAP_CENTS=$ApprovedCapCents",
  "VQC_VERTEX_PINNED_POLICY_SHA256=$PolicySha256"
) -join ','
[void](Run-Gcloud -CliArgs @('run','services','update',$serviceName,
  "--region=$region","--project=$project",
  '--no-traffic',
  "--update-env-vars=$envUpdate"))
$after=Run-Gcloud -CliArgs @('run','services','describe',$serviceName,
  "--region=$region","--project=$project",'--format=json') | ConvertFrom-Json
$updated=$after.spec.template.spec
foreach($keyValue in $envUpdate.Split(',')){
  $parts=$keyValue.Split('=',2)
  $actual=''
  foreach($item in @($updated.containers[0].env)){
    if($null -ne $item -and $item.name -ceq $parts[0]){$actual=[string]$item.value}
  }
  if($actual -cne $parts[1]){throw 'VQC_STAGING_POST_UPDATE_VERIFY_FAILED'}
}
Write-Output 'VQC_STAGING_VERTEX_CONFIG_APPLIED_AND_VERIFIED: NEW REVISION WITH NO TRAFFIC. No paid inference performed; active traffic unchanged.'
