#Requires -Version 5.1
<#
.SYNOPSIS
  VQC Gate S2: One-Shot Client Live Authorization & Execution Wrapper.
  Contract: VQC-S2-ONE-SHOT-AUTHORIZATION-01

.DESCRIPTION
  Guards the live cross-user Firestore security rules test with:
  1. Mandatory explicit operator confirmation banner & prompt.
  2. Pre-execution git status, SHA-256 file hashes & 4-path scope manifest.
  3. Single-execution marker lifetime (cleared immediately in finally block).
  4. Non-repetition guarantee (no automatic retry on failure).
  5. Independent 4-document read-only post-live residue audit.
  6. Credential cleanup on every exit path.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $false)]
  [string]$ConfirmationInput,

  [Parameter(Mandatory = $false)]
  [ValidateSet('live', 'dryrun', 'simulated-pass', 'simulated-fail', 'simulated-residual')]
  [string]$Mode = 'live',

  [Parameter(Mandatory = $false)]
  [string]$EvidenceDir,

  [Parameter(Mandatory = $false)]
  [string]$RunId
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$PROJECT_ID = 'analise-de-videos-vqc-staging'
$PROJECT_NUMBER = '86434161634'
$COLLECTION = 'games'
$REQUIRED_CONFIRMATION = 'I_AUTHORIZE_VQC_S2_CLIENT_LIVE_ONE_SHOT'

# 1. Generate or validate 32-hex Run ID
if (-not $RunId) {
  $bytes = New-Object byte[] 16
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $RunId = [System.BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
} elseif ($RunId -notmatch '^[0-9a-f]{32}$') {
  Write-Error "VQC_S2_AUTH_SAFETY_BLOCKED: RunId must be exactly 32 hex characters."
  exit 1
}

$docA = "vqc_s2_${RunId}_a"
$docB = "vqc_s2_${RunId}_b"
$docIllegalSet = "vqc_s2_illegal_set_vqc_s2_${RunId}_a"
$docForged = "vqc_s2_forged_vqc_s2_${RunId}_b"

# 2. Guard: Authorization markers must NOT exist prior to explicit confirmation
if ($env:VQC_S2_LIVE_WRITE_CONFIRM -or $env:VQC_S2_CLIENT_LIVE_CONFIRM) {
  Write-Error "VQC_S2_AUTH_SAFETY_BLOCKED: Marcadores de autorizacao já estavam presentes no ambiente antes da confirmacao explicita. Remova VQC_S2_LIVE_WRITE_CONFIRM e VQC_S2_CLIENT_LIVE_CONFIRM antes de prosseguir."
  exit 1
}

# 3. Display explicit operator confirmation banner
Write-Host ""
Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host " VQC 7.3 - S2 CLIENT CROSS-USER ONE-SHOT AUTHORIZATION GATE" -ForegroundColor Cyan
Write-Host " Contrato: VQC-S2-ONE-SHOT-AUTHORIZATION-01" -ForegroundColor Cyan
Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host " Projeto Staging:     $PROJECT_ID"
Write-Host " Numero do Projeto:   $PROJECT_NUMBER"
Write-Host " Colecao Firestore:   $COLLECTION"
Write-Host " Run ID:              $RunId"
Write-Host ""
Write-Host " Quatro Caminhos Possiveis:" -ForegroundColor Yellow
Write-Host "   1. Admin Doc A:      $COLLECTION/$docA"
Write-Host "   2. Admin Doc B:      $COLLECTION/$docB"
Write-Host "   3. Client Set Deny:  $COLLECTION/$docIllegalSet"
Write-Host "   4. Client Forge Deny: $COLLECTION/$docForged"
Write-Host ""
Write-Host " Documentos Sinteticos Previstos: 2 (criados pelo Admin SDK, 0 pelo Client SDK)"
Write-Host " Cenarios de Security Rules:     13 verificacoes individuais com evidencias"
Write-Host " Cleanup de Seguranca:           Reverso por proveniencia com lastUpdateTime precondition"
Write-Host " Auditoria Independente:         audit-postlive.ts (todos os 4 caminhos devem estar ausentes)"
Write-Host " Isolamento de Producao:         analise-de-videos-vqc (706973594445) BLOQUEADA."
Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host ""

# 4. Solicit operator confirmation
if (-not $ConfirmationInput) {
  Write-Host "Para autorizar esta execucao unica, digite exatamente:" -ForegroundColor Yellow
  Write-Host "  $REQUIRED_CONFIRMATION" -ForegroundColor Green
  $ConfirmationInput = Read-Host "Confirmacao"
}

if ($ConfirmationInput -cne $REQUIRED_CONFIRMATION) {
  Write-Error "VQC_S2_OPERATOR_AUTHORIZATION_DENIED: Autorizacao cancelada ou texto incorreto. Nenhuma escrita foi realizada."
  exit 1
}

Write-Host "Autorizacao do operador confirmada com sucesso." -ForegroundColor Green
Write-Host ""

# 5. Initialize Evidence Directory (outside git)
$timestamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
if (-not $EvidenceDir) {
  $baseDir = Join-Path $env:LOCALAPPDATA "VQC\s2-client-evidence"
  $EvidenceDir = Join-Path $baseDir $timestamp
}
if (-not (Test-Path $EvidenceDir)) {
  New-Item -ItemType Directory -Path $EvidenceDir -Force | Out-Null
}

# 6. Capture traceability metadata
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Resolve-Path (Join-Path $scriptDir "..\..")

function Get-FileSha256([string]$filePath) {
  if (Test-Path $filePath) {
    (Get-FileHash -Path $filePath -Algorithm SHA256).Hash.ToLowerInvariant()
  } else {
    "file_not_found"
  }
}

$gitBranch = ""
$gitCommit = ""
$gitStatus = ""
try {
  $gitBranch = (git -C $repoRoot rev-parse --abbrev-ref HEAD 2>$null).Trim()
  $gitCommit = (git -C $repoRoot rev-parse HEAD 2>$null).Trim()
  $gitStatus = (git -C $repoRoot status --porcelain 2>$null) -join "`n"
} catch {
  $gitBranch = "unknown"
  $gitCommit = "unknown"
  $gitStatus = "git_unavailable"
}

$harnessPath = Join-Path $scriptDir "client-cross-user.ts"
$wrapperPath = $MyInvocation.MyCommand.Path
$auditPath = Join-Path $scriptDir "audit-postlive.ts"
$scopedPath = Join-Path $repoRoot "server\staging\s2ScopedFirestore.ts"

$preflightManifest = @{
  contract = "VQC-S2-ONE-SHOT-AUTHORIZATION-01"
  timestamp = $timestamp
  runId = $RunId
  mode = $Mode
  git = @{
    branch = $gitBranch
    commit = $gitCommit
    statusPorcelain = $gitStatus
  }
  fileHashes = @{
    clientCrossUser = Get-FileSha256 $harnessPath
    invokeClientLive = Get-FileSha256 $wrapperPath
    auditPostlive = Get-FileSha256 $auditPath
    s2ScopedFirestore = Get-FileSha256 $scopedPath
  }
  scope = @{
    project = $PROJECT_ID
    projectNumber = $PROJECT_NUMBER
    collection = $COLLECTION
    paths = @{
      docA = $docA
      docB = $docB
      docIllegalSet = $docIllegalSet
      docForged = $docForged
    }
  }
}

$manifestJson = $preflightManifest | ConvertTo-Json -Depth 6
Set-Content -Path (Join-Path $EvidenceDir "preflight-manifest.json") -Value ($manifestJson + "`n") -Encoding utf8
Write-Host "Manifesto de rastreabilidade salvo em: $(Join-Path $EvidenceDir 'preflight-manifest.json')" -ForegroundColor Gray

# 7. Execution lifecycle
$liveExitCode = 0
$auditExitCode = 0
$clientOutput = ""
$auditOutput = ""

try {
  # Define markers ONLY after explicit confirmation
  $env:VQC_ENVIRONMENT = "staging"
  $env:GCP_PROJECT_ID = $PROJECT_ID
  $env:GOOGLE_CLOUD_PROJECT = $PROJECT_ID
  $env:GCP_PROJECT_NUMBER = $PROJECT_NUMBER
  $env:VQC_S2_RUN_ID = $RunId
  $env:VQC_S2_LIVE_WRITE_CONFIRM = "I_AUTHORIZE_S2_SYNTHETIC_STAGING_WRITES"
  $env:VQC_S2_CLIENT_LIVE_CONFIRM = "I_AUTHORIZE_S2_CLIENT_CROSS_USER_LIVE"

  Write-Host "Iniciando execucao em modo: $Mode" -ForegroundColor Cyan

  $prevEAP = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    switch ($Mode) {
      'live' {
        $clientOutput = & npx tsx tools/staging-s2/client-cross-user.ts --live 2>&1 | Out-String
        $liveExitCode = $LASTEXITCODE
      }
      'dryrun' {
        $clientOutput = & npx tsx tools/staging-s2/client-cross-user.ts --dry-run 2>&1 | Out-String
        $liveExitCode = $LASTEXITCODE
      }
      'simulated-pass' {
        $clientOutput = "VQC_S2_CLIENT_CROSS_USER_SIMULATED_PASS `n`nVQC_S2_CLIENT_CROSS_USER_PASS"
        $liveExitCode = 0
      }
      'simulated-fail' {
        $clientOutput = "VQC_S2_CLIENT_CROSS_USER_SIMULATED_FAIL: Simulated live error"
        $liveExitCode = 1
      }
      'simulated-residual' {
        $clientOutput = "VQC_S2_CLIENT_CROSS_USER_SIMULATED_PASS"
        $liveExitCode = 0
      }
    }
  } catch {
    $clientOutput += "`n" + $_.ToString()
    if ($liveExitCode -eq 0) { $liveExitCode = 1 }
  } finally {
    $ErrorActionPreference = $prevEAP
  }

  Set-Content -Path (Join-Path $EvidenceDir "client-live.txt") -Value $clientOutput -Encoding utf8
  Write-Host $clientOutput

} finally {
  # Strict teardown of markers and credentials regardless of success or failure
  Remove-Item Env:VQC_S2_LIVE_WRITE_CONFIRM -ErrorAction SilentlyContinue
  Remove-Item Env:VQC_S2_CLIENT_LIVE_CONFIRM -ErrorAction SilentlyContinue
  Remove-Item Env:VQC_S2_RUN_ID -ErrorAction SilentlyContinue
  Remove-Item Env:VQC_S2_USER_A_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:VQC_S2_USER_B_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:VQC_S2_USER_A_CUSTOM_TOKEN -ErrorAction SilentlyContinue
  Remove-Item Env:VQC_S2_USER_B_CUSTOM_TOKEN -ErrorAction SilentlyContinue
  Remove-Item Env:VQC_S2_FIREBASE_WEB_API_KEY -ErrorAction SilentlyContinue
}

# 8. Non-repetition enforcement: If live failed, do NOT execute a second live
if ($liveExitCode -ne 0) {
  Write-Host "Execucao live reportou codigo $liveExitCode. Nenhuma segunda execucao automatica sera realizada." -ForegroundColor Yellow
}

# 9. Post-live independent read-only audit
Write-Host ""
Write-Host "Executando auditoria independente pós-live (4 caminhos)..." -ForegroundColor Cyan

if ($Mode -eq 'dryrun') {
  $auditOutput = "VQC_S2_POSTLIVE_RESULT {`"runId`":`"$RunId`",`"residueCount`":0,`"residues`":[],`"note`":`"dryrun_mode_no_cloud_calls`"} `nVQC_S2_POSTLIVE_ZERO_RESIDUE_PASS"
  $auditExitCode = 0
} elseif ($Mode -eq 'simulated-residual') {
  $auditOutput = "VQC_S2_POSTLIVE_RESULT {`"residueCount`":1,`"residues`":[`"$docA`"]} `nVQC_S2_POSTLIVE_RESIDUE_BLOCKED"
  $auditExitCode = 2
} elseif ($Mode -like 'simulated*') {
  $auditOutput = "VQC_S2_POSTLIVE_RESULT {`"runId`":`"$RunId`",`"residueCount`":0,`"residues`":[]} `nVQC_S2_POSTLIVE_ZERO_RESIDUE_PASS"
  $auditExitCode = 0
} else {
  $prevEAP = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $auditOutput = & npx tsx tools/staging-s2/audit-postlive.ts $docA $docB $docIllegalSet $docForged 2>&1 | Out-String
    $auditExitCode = $LASTEXITCODE
  } catch {
    $auditOutput += "`n" + $_.ToString()
    if ($auditExitCode -eq 0) { $auditExitCode = 1 }
  } finally {
    $ErrorActionPreference = $prevEAP
  }
}

Set-Content -Path (Join-Path $EvidenceDir "postlive-audit.txt") -Value $auditOutput -Encoding utf8
Write-Host $auditOutput

# 10. Audit verification and zero-residue check
$auditPassed = ($auditExitCode -eq 0) -and ($auditOutput -match 'VQC_S2_POSTLIVE_ZERO_RESIDUE_PASS') -and ($auditOutput -notmatch 'VQC_S2_POSTLIVE_RESIDUE_BLOCKED')

if (-not $auditPassed) {
  Write-Error "VQC_S2_ONESHOT_AUDIT_RESIDUE_BLOCKED: Auditoria pos-live falhou ou detectou residuos sinteticos. Codigo de saida: $auditExitCode"
  exit 2
}

if ($liveExitCode -ne 0) {
  Write-Error "VQC_S2_ONESHOT_LIVE_FAILED: Execucao live reportou falha (codigo $liveExitCode). Residuos foram limpos com sucesso."
  exit 1
}

# 11. Final SHA-256 evidence manifest
$evidenceFiles = Get-ChildItem -Path $EvidenceDir -File
$checksums = @()
foreach ($file in $evidenceFiles) {
  $hash = (Get-FileHash -Path $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  $checksums += "$hash  $($file.Name)"
}
Set-Content -Path (Join-Path $EvidenceDir "evidence-hashes.sha256") -Value ($checksums -join "`n") -Encoding utf8

Write-Host ""
Write-Host "================================================================================" -ForegroundColor Green
Write-Host " VQC_S2_ONESHOT_OPERATOR_AUTHORIZATION_READY" -ForegroundColor Green
Write-Host " Evidencias salvas em: $EvidenceDir" -ForegroundColor Green
Write-Host "================================================================================" -ForegroundColor Green
exit 0
