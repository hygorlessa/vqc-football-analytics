#requires -Version 5.1
<#
.SYNOPSIS
  VQC 7.4.1 local-only ByteTrack A/B pilot for approved DEVELOPMENT evidence.
.DESCRIPTION
  Default: read-only preflight. -Execute creates a NEW private output folder and
  runs existing VQC conservative association, ByteTrack challenger and paired GOLD
  comparison. Does NOT install packages, download weights, upload data or deploy.
  HOLDOUT, unclear split or private evidence inside git are NOT allowed.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Manifest,
    [Parameter(Mandatory = $true)][string]$Detections,
    [Parameter(Mandatory = $true)][string]$OutputDir,
    [string]$Gold,
    [string]$Python = (Join-Path $env:USERPROFILE 'vqc-detector-env\Scripts\python.exe'),
    [switch]$DevelopmentConfirmed,
    [switch]$Execute
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Invoke-Checked([string]$Label, [scriptblock]$Command) {
    Write-Host "[VQC 7.4.1] $Label"
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "VQC_STAGE_FAILED: $Label ($LASTEXITCODE). Partial outputs, if any, remain private."
    }
}
function Assert-PrivatePath([string]$Full, [string]$Root, [string]$Label) {
    if ($Full.Equals($Root, [StringComparison]::OrdinalIgnoreCase) -or
        $Full.StartsWith(($Root.TrimEnd('\') + '\'), [StringComparison]::OrdinalIgnoreCase)) {
        throw "$Label must be outside the versioned VQC repository"
    }
}

if (-not $DevelopmentConfirmed) {
    throw 'Explicit -DevelopmentConfirmed is required. Never use HOLDOUT or unknown split.'
}
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath.TrimEnd('\')
$manifestPath = (Resolve-Path -LiteralPath $Manifest).ProviderPath
$detectionPath = (Resolve-Path -LiteralPath $Detections).ProviderPath
$pythonPath = (Resolve-Path -LiteralPath $Python).ProviderPath
$outputParent = Split-Path -Parent ([IO.Path]::GetFullPath($OutputDir))
$outputParentPath = (Resolve-Path -LiteralPath $outputParent).ProviderPath
$outputPath = [IO.Path]::GetFullPath($OutputDir)

foreach ($name in @($manifestPath,$detectionPath,$outputParentPath,$outputPath)) {
    Assert-PrivatePath $name $repo 'Development path'
}
if ($manifestPath -eq $detectionPath) { throw 'Manifest and detections must be separate files' }
if (Test-Path -LiteralPath $outputPath) { throw 'OutputDir must not exist; existing evidence is never overwritten' }
if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf)) { throw 'Python executable not found' }
if (-not (Test-Path -LiteralPath (Join-Path $repo 'node_modules\tsx\dist\cli.mjs') -PathType Leaf)) {
    throw 'Local npm dependencies are missing; run npm ci separately after reviewing them'
}

$goldPath = $null
if ($Execute) {
    if ([string]::IsNullOrWhiteSpace($Gold)) { throw 'Gold is required only for -Execute' }
    $goldPath = (Resolve-Path -LiteralPath $Gold).ProviderPath
    Assert-PrivatePath $goldPath $repo 'Coach GOLD'
    if ($goldPath -eq $manifestPath -or $goldPath -eq $detectionPath) { throw 'GOLD input aliases another input file' }
}
# The Python --preflight-only path must have an existing parent, but creates no file.
$preflightOutput = Join-Path $outputParentPath '.vqc-bytetrack-readonly-preflight.json'
$originalLocation = Get-Location
try {
    Set-Location -LiteralPath $repo
    Invoke-Checked 'Private evidence and physical frame preflight' {
        & $pythonPath 'scripts/experiment-bytetrack-player-perception-offline.py' `
          --manifest $manifestPath --detections $detectionPath --out $preflightOutput `
          --development-confirmed --preflight-only
    }
    Invoke-Checked 'Existing VQC detections integrity review' {
        & node 'node_modules/tsx/dist/cli.mjs' 'scripts/review-dense-detections.ts' `
          $manifestPath $detectionPath
    }
    if (-not $Execute) {
        Write-Host 'VQC_PREFLIGHT_READY_NOT_ACCURACY_CERTIFIED — use -Execute with -Gold only after reviewing source rights/split.'
        return
    }
    # Only now create a new, private destination. Failures leave evidence for audit.
    $null = New-Item -ItemType Directory -Path $outputPath -ErrorAction Stop
    $baseline = Join-Path $outputPath 'baseline-associations.json'
    $challenger = Join-Path $outputPath 'bytetrack-associations.json'
    $paired = Join-Path $outputPath 'paired-coach-gold-report.json'
    Invoke-Checked 'Baseline association (same detector evidence)' {
        & node 'node_modules/tsx/dist/cli.mjs' 'scripts/associate-players-offline.ts' `
          $manifestPath $detectionPath $baseline
    }
    Invoke-Checked 'ByteTrack association challenger (without GOLD)' {
        & $pythonPath 'scripts/experiment-bytetrack-player-perception-offline.py' `
          --manifest $manifestPath --detections $detectionPath --out $challenger `
          --development-confirmed
    }
    Invoke-Checked 'Paired comparison with human DEVELOPMENT GOLD' {
        & node 'node_modules/tsx/dist/cli.mjs' 'scripts/benchmark-bytetrack-associations-offline.ts' `
          $manifestPath $goldPath $detectionPath $challenger $paired
    }
    Write-Host 'VQC_PAIRED_DEVELOPMENT_PILOT_COMPLETE_NOT_CERTIFIED'
    Write-Host "Results preserved locally: $paired"
    Write-Host 'No promotion to product, tactical confidence, motion or production has occurred.'
}
finally {
    Set-Location -LiteralPath $originalLocation.ProviderPath
}
