# VQC 7.4.0-B: run or preflight a reviewed, isolated local single-clip pilot.
# No cloud, no upload, no deployment, no writes to GOLD or existing results.
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Manifest,
  [Parameter(Mandatory = $true)][string]$CoachGold,
  [Parameter(Mandatory = $true)][string]$SourceVideo,
  [Parameter(Mandatory = $true)][string]$OutputDir,
  [string]$Model = (Join-Path (Join-Path $env:USERPROFILE 'VQC-models') 'yolox_s-0.1.1rc0.onnx'),
  [string]$Python = (Join-Path (Join-Path $env:USERPROFILE 'vqc-detector-env') 'Scripts\python.exe'),
  [switch]$ModelLicenseReviewed,
  [switch]$Execute
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ExpectedSha = 'c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063'
if (-not $ModelLicenseReviewed) {
  throw 'VQC_REVIEW_MODEL_LICENSE_FIRST: pass -ModelLicenseReviewed only after reviewing Apache-2.0 and weight rights'
}
$pythonExe = (Resolve-Path -LiteralPath $Python -ErrorAction Stop).ProviderPath
$modelFile = (Resolve-Path -LiteralPath $Model -ErrorAction Stop).ProviderPath
$manifestFile = (Resolve-Path -LiteralPath $Manifest -ErrorAction Stop).ProviderPath
$goldFile = (Resolve-Path -LiteralPath $CoachGold -ErrorAction Stop).ProviderPath
$sourceFile = (Resolve-Path -LiteralPath $SourceVideo -ErrorAction Stop).ProviderPath
foreach ($file in @($pythonExe, $modelFile, $manifestFile, $goldFile, $sourceFile)) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
    throw ('VQC_PILOT_REQUIRED_FILE_MISSING: ' + $file)
  }
}
$hash = (Get-FileHash -LiteralPath $modelFile -Algorithm SHA256).Hash.ToLowerInvariant()
if ($hash -cne $ExpectedSha) {
  throw ('VQC_PILOT_OFFICIAL_MODEL_SHA256_MISMATCH: ' + $hash)
}
$script = Join-Path $PSScriptRoot 'run-paired-detector-pilot-offline.py'
$cliArgs = @(
  $script,
  '--manifest', $manifestFile,
  '--coach-gold', $goldFile,
  '--source-video', $sourceFile,
  '--model', $modelFile,
  '--model-sha256', $ExpectedSha,
  '--model-license-reviewed',
  '--yolox-head', 'raw',
  '--input-size', '640',
  '--hog-min-score', '0.5',
  '--yolox-min-score', '0.5',
  '--output-dir', $OutputDir
)
if (-not $Execute) {
  $cliArgs += '--preflight-only'
  Write-Output 'VQC_SINGLE_CLIP_PREFLIGHT_ONLY: no detector inference, no output directory creation'
} else {
  Write-Output 'VQC_SINGLE_CLIP_EXPERIMENTAL_EXECUTION: outputs written ONLY to the new local directory'
}
& $pythonExe @cliArgs
if ($LASTEXITCODE -ne 0) {
  throw ('VQC_PILOT_REJECTED_OR_FAILED: exit ' + $LASTEXITCODE)
}
