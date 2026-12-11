#Requires -Version 5.1
<#
.SYNOPSIS
  Registers the Thunderbird Local AI Writer Native Messaging Host for the current Windows user.
#>
[CmdletBinding()]
param(
  [string]$NodePath = ""
)

$ErrorActionPreference = "Stop"

$HostName = "com.tb_local_ai_writer.host"
$ExtensionId = "local-ai-writer@hsuga.github.io"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$NativeHostDir = Join-Path $RepoRoot "native-host"
$HostScript = Join-Path $NativeHostDir "host.mjs"

if (-not (Test-Path $HostScript)) {
  throw "host.mjs not found: $HostScript"
}

if ([string]::IsNullOrWhiteSpace($NodePath)) {
  $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($null -eq $nodeCmd) {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  }
  if ($null -eq $nodeCmd) {
    throw "Node.js (node.exe) not found. Please install Node.js or pass -NodePath."
  }
  $NodePath = $nodeCmd.Source
}

if (-not (Test-Path $NodePath)) {
  throw "Specified Node.js path does not exist: $NodePath"
}

$LauncherPath = Join-Path $NativeHostDir "host.cmd"
$LauncherContent = "@echo off`r`n`"$NodePath`" `"$HostScript`" %*`r`n"
[System.IO.File]::WriteAllText($LauncherPath, $LauncherContent, (New-Object System.Text.UTF8Encoding($false)))

$ManifestDir = Join-Path $env:LOCALAPPDATA "tb-local-ai-writer"
if (-not (Test-Path $ManifestDir)) {
  New-Item -ItemType Directory -Path $ManifestDir -Force | Out-Null
}
$ManifestPath = Join-Path $ManifestDir "$HostName.json"

$ManifestObj = [ordered]@{
  name               = $HostName
  description        = "Thunderbird Local AI Writer Native Messaging Host (Codex / Claude / Antigravity)"
  path               = $LauncherPath
  type               = "stdio"
  allowed_extensions = @($ExtensionId)
}
$ManifestJson = $ManifestObj | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($ManifestPath, $ManifestJson, (New-Object System.Text.UTF8Encoding($false)))

$RegKeyPath = "HKCU:\Software\Mozilla\NativeMessagingHosts\$HostName"
if (-not (Test-Path $RegKeyPath)) {
  New-Item -Path $RegKeyPath -Force | Out-Null
}
Set-ItemProperty -Path $RegKeyPath -Name "(Default)" -Value $ManifestPath

Write-Host "============================================================" -ForegroundColor Green
Write-Host "Thunderbird Local AI Writer Native Host registered." -ForegroundColor Green
Write-Host "  Node.js   : $NodePath"
Write-Host "  Launcher  : $LauncherPath"
Write-Host "  Manifest  : $ManifestPath"
Write-Host "  Registry  : $RegKeyPath"
Write-Host "============================================================" -ForegroundColor Green
