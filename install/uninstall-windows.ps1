#Requires -Version 5.1
<#
.SYNOPSIS
  Unregisters the Thunderbird Local AI Writer Native Messaging Host for the current Windows user.
#>
$ErrorActionPreference = "Stop"

$HostName = "com.tb_local_ai_writer.host"
$RegKeyPath = "HKCU:\Software\Mozilla\NativeMessagingHosts\$HostName"
$ManifestDir = Join-Path $env:LOCALAPPDATA "tb-local-ai-writer"
$ManifestPath = Join-Path $ManifestDir "$HostName.json"

if (Test-Path $RegKeyPath) {
  Remove-Item -Path $RegKeyPath -Recurse -Force
  Write-Host "Removed registry key: $RegKeyPath"
}

if (Test-Path $ManifestPath) {
  Remove-Item -Path $ManifestPath -Force
  Write-Host "Removed manifest: $ManifestPath"
}

Write-Host "Uninstall completed." -ForegroundColor Green
