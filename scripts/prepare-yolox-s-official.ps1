# VQC 7.4.0-B — official, independently hashed YOLOX-S model for an OFFLINE pilot.
# Operator-invoked only. No video, gold, tracking, training, cloud or inference.
# Does not execute from GitHub Actions or the Windows self-hosted runner.
[CmdletBinding()]
param(
  [string]$DestinationDirectory = (Join-Path $env:USERPROFILE 'VQC-models')
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$OfficialUrl = 'https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_s.onnx'
$ModelName = 'yolox_s-0.1.1rc0.onnx'
$ExpectedBytes = [long]35858002
$ExpectedSha256 = 'c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063'
# Two independent public SHA listings (not a GitHub release digest):
# https://huggingface.co/hr16/yolox-onnx/blob/main/yolox_s.onnx
# https://github.com/guojin-yan/TensorRT-CSharp-API/blob/TensorRtSharp4.0/samples/assets/demo-model-inventory.json
# Upstream model/license: https://github.com/Megvii-BaseDetection/YOLOX
# Read the upstream Apache-2.0 license and distribution terms before applying
# --model-license-reviewed to private or commercial footage.

if ([string]::IsNullOrWhiteSpace($DestinationDirectory)) {
  throw 'VQC_MODEL_DIRECTORY_REQUIRED'
}
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$requested = [System.IO.Path]::GetFullPath($DestinationDirectory)
$cmp = [System.StringComparison]::OrdinalIgnoreCase
if ($requested.Equals($repoRoot, $cmp) -or
    $requested.StartsWith($repoRoot.TrimEnd([char]92, [char]47) + [System.IO.Path]::DirectorySeparatorChar, $cmp)) {
  throw 'VQC_PRIVATE_MODEL_MUST_STAY_OUTSIDE_REPOSITORY'
}
if (-not (Test-Path -LiteralPath $requested -PathType Container)) {
  $null = New-Item -ItemType Directory -Path $requested -ErrorAction Stop
}
$directory = (Resolve-Path -LiteralPath $requested -ErrorAction Stop).ProviderPath
if ($directory.Equals($repoRoot, $cmp) -or
    $directory.StartsWith($repoRoot.TrimEnd([char]92, [char]47) + [System.IO.Path]::DirectorySeparatorChar, $cmp)) {
  throw 'VQC_MODEL_DIRECTORY_RESOLVES_INSIDE_REPOSITORY'
}
$dest = Join-Path $directory $ModelName
function Assert-OfficialModel([string]$file) {
  $info = Get-Item -LiteralPath $file -ErrorAction Stop
  if ($info.Length -ne $ExpectedBytes) {
    throw ('VQC_OFFICIAL_MODEL_SIZE_MISMATCH: expected ' + $ExpectedBytes + ', got ' + $info.Length)
  }
  $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
  if ($actual -cne $ExpectedSha256) {
    throw ('VQC_OFFICIAL_MODEL_SHA256_MISMATCH: expected ' + $ExpectedSha256 + ', got ' + $actual)
  }
}
if (Test-Path -LiteralPath $dest) {
  Assert-OfficialModel $dest
  Write-Output ('VQC_OFFICIAL_MODEL_VERIFIED_EXISTING ' + $dest)
  Write-Output ('VQC_OFFICIAL_MODEL_SHA256 ' + $ExpectedSha256)
  return
}
$temp = Join-Path $directory ('.vqc-yolox-download-' + [guid]::NewGuid().ToString('N') + '.partial')
try {
  Write-Output 'VQC_OFFICIAL_MODEL_DOWNLOAD_STARTED: official Megvii GitHub release only'
  Invoke-WebRequest -Uri $OfficialUrl -OutFile $temp -MaximumRedirection 8 -UseBasicParsing -ErrorAction Stop
  Assert-OfficialModel $temp
  # Move to a new filename only after size and checksum verification; do not
  # overwrite an existing model if another invocation finished first.
  [System.IO.File]::Move($temp, $dest)
  Write-Output ('VQC_OFFICIAL_MODEL_VERIFIED_NEW ' + $dest)
  Write-Output ('VQC_OFFICIAL_MODEL_SHA256 ' + $ExpectedSha256)
  Write-Output 'MODEL_ONLY: no actual football footage or YOLOX inference was processed'
} finally {
  if (Test-Path -LiteralPath $temp) {
    Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
  }
}
