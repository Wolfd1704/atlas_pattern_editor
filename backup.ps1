<#
  backup.ps1 - copy this project to an external drive and write a SHA-256 manifest.

  Usage:
    powershell -NoProfile -ExecutionPolicy Bypass -File .\backup.ps1
    .\backup.ps1 -TargetRoot "E:\Backup"

  The script is ASCII-only on purpose: Windows PowerShell 5.1 reads BOM-less
  scripts as ANSI, and Cyrillic literals would break. Paths with Cyrillic are
  fine because they come from $PSScriptRoot or are passed as arguments.
#>
[CmdletBinding()]
param(
  [string]$Source = '',
  [string]$TargetRoot = 'F:\Backup'
)

$ErrorActionPreference = 'Stop'

# $PSScriptRoot is not always available in param defaults on Windows PowerShell 5.1.
if (-not $Source) { $Source = $PSScriptRoot }
if (-not $Source) { $Source = Split-Path -Parent $MyInvocation.MyCommand.Path }

function Fail([string]$Message) {
  Write-Host "ERROR: $Message" -ForegroundColor Red
  exit 1
}

if (-not (Test-Path -LiteralPath $Source -PathType Container)) {
  Fail "Source folder not found: $Source"
}
if (-not (Test-Path -LiteralPath $TargetRoot -PathType Container)) {
  Fail "Target folder not found: $TargetRoot"
}

$sourceSize = (Get-ChildItem -LiteralPath $Source -Recurse -Force -File |
  Measure-Object -Property Length -Sum).Sum
if (-not $sourceSize) { $sourceSize = 0 }

$drive = (Get-Item -LiteralPath $TargetRoot).PSDrive
if ($drive -and $drive.Free -and $drive.Free -lt ($sourceSize + 50MB)) {
  Fail ("Not enough free space on {0}: need {1:N1} MB" -f $drive.Name, (($sourceSize + 50MB) / 1MB))
}

$stamp = Get-Date -Format 'yyyy-MM-dd'
$dest = Join-Path $TargetRoot ("Atlas_patterns_3_" + $stamp)
if (Test-Path -LiteralPath $dest) {
  $dest = Join-Path $TargetRoot ("Atlas_patterns_3_" + $stamp + "_" + (Get-Date -Format 'HHmmss'))
}
if (Test-Path -LiteralPath $dest) {
  Fail "Destination already exists: $dest"
}

Write-Host "Source: $Source"
Write-Host "Target: $dest"
New-Item -ItemType Directory -Path $dest | Out-Null

Get-ChildItem -LiteralPath $Source -Force | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $dest -Recurse -Force
}

$files = @(Get-ChildItem -LiteralPath $dest -Recurse -Force -File)
$rows = foreach ($f in $files) {
  [pscustomobject]@{
    Path   = $f.FullName.Substring($dest.Length + 1)
    Size   = $f.Length
    SHA256 = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash
  }
}
$manifest = Join-Path $dest 'SHA256SUMS.csv'
$rows | Sort-Object Path | Export-Csv -LiteralPath $manifest -NoTypeInformation -Encoding UTF8

$info = @(
  "Project: Atlas patterns 3",
  "Source: $Source",
  "Created: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
  "Files: $($files.Count)",
  "Bytes: $sourceSize",
  "Manifest: SHA256SUMS.csv"
)
$info | Set-Content -LiteralPath (Join-Path $dest 'backup-info.txt') -Encoding UTF8

Write-Host ""
Write-Host ("Copied {0} files, {1:N1} MB." -f $files.Count, ($sourceSize / 1MB))
Write-Host "OK: $dest"
