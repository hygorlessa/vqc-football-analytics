#Requires -Version 5.1
<#
.SYNOPSIS
  Diagnose and (only by explicit local operator action) recover VQC-WINDOWS-LOCAL.
.DESCRIPTION
  Read-only by default. This script is intentionally NOT referenced by any remote
  workflow; it cannot execute while the runner is disconnected. It touches only
  the specifically named Windows service. It does not install tools, inspect
  media, query credentials, access GOLD/HOLDOUT or alter VQC source files.
.EXAMPLE
  .\recover-vqc-runner.ps1
.EXAMPLE
  .\recover-vqc-runner.ps1 -RecoverStopped
.EXAMPLE
  .\recover-vqc-runner.ps1 -RestartStale -Confirm
#>
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
  [switch]$RecoverStopped,
  [switch]$RestartStale
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ($RecoverStopped -and $RestartStale) {
  throw 'VQC_RECOVERY_CHOOSE_ONE_ACTION'
}

$services = @(Get-Service -Name 'actions.runner.*' -ErrorAction SilentlyContinue |
  Where-Object {
    $_.Name -match '(?i)VQC-WINDOWS-LOCAL' -or
    $_.DisplayName -match '(?i)VQC-WINDOWS-LOCAL'
  })
if ($services.Count -ne 1) {
  Write-Output ('VQC_RUNNER_DISCOVERY_MATCHES=' + $services.Count)
  Get-Service -Name 'actions.runner.*' -ErrorAction SilentlyContinue |
    Select-Object Name, Status, DisplayName |
    Format-Table -AutoSize
  throw 'VQC_RUNNER_NOT_UNIQUELY_IDENTIFIED_NO_CHANGES'
}
$runner = $services[0]
Write-Output ('VQC_RUNNER_SERVICE=' + $runner.Name)
Write-Output ('VQC_RUNNER_BEFORE=' + $runner.Status)

if ($RecoverStopped) {
  if ($runner.Status -eq 'Running') {
    Write-Output 'VQC_RUNNER_ALREADY_RUNNING_USE_RESTARTSTALE_ONLY_IF_NO_JOB_IS_ACTIVE'
  }
  elseif ($runner.Status -eq 'Stopped') {
    if ($PSCmdlet.ShouldProcess($runner.Name, 'Start stopped VQC runner service')) {
      Start-Service -Name $runner.Name -ErrorAction Stop
      Write-Output 'VQC_RUNNER_START_REQUESTED'
    }
  }
  else {
    throw 'VQC_RUNNER_UNEXPECTED_STATE_NO_CHANGES'
  }
}

if ($RestartStale) {
  if ($runner.Status -ne 'Running') {
    throw 'VQC_RUNNER_NOT_RUNNING_USE_RECOVERSTOPPED'
  }
  # Explicit separate flag + ShouldProcess; never interrupt a service by default.
  # Operator must first confirm in GitHub Actions that no VQC job is running.
  if ($PSCmdlet.ShouldProcess($runner.Name, 'Restart stale VQC runner service (confirm no active job first)')) {
    Restart-Service -Name $runner.Name -Force -ErrorAction Stop
    Write-Output 'VQC_RUNNER_RESTART_REQUESTED'
  }
}

$after = Get-Service -Name $runner.Name -ErrorAction Stop
Write-Output ('VQC_RUNNER_AFTER=' + $after.Status)
Write-Output 'VQC_RUNNER_CHECK_ACTIONS_QUEUE=https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40211503802'
