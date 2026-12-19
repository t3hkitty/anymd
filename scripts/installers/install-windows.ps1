#Requires -Version 5.1
<#
.SYNOPSIS
    Installs AnyMD standalone Windows GUI executable (`anyMD-win-x64.exe`) locally
    into %LOCALAPPDATA%\AnyMD with SHA-256 verification and a Start Menu shortcut.
#>
[CmdletBinding()]
param(
    [string]$SourceDir = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'release'),
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'AnyMD'),
    [switch]$CreateShortcut = $true
)

$ErrorActionPreference = 'Stop'

$exeSrc = Join-Path $SourceDir 'anyMD-win-x64.exe'
if (-not (Test-Path -LiteralPath $exeSrc)) {
    throw "anyMD-win-x64.exe not found at $exeSrc. Run 'npm run package:exe' first."
}

$sumsPath = Join-Path $SourceDir 'SHA256SUMS.txt'
if (Test-Path -LiteralPath $sumsPath) {
    $expectedLine = Get-Content -LiteralPath $sumsPath | Where-Object { $_ -match 'anyMD-win-x64\.exe' } | Select-Object -First 1
    if ($expectedLine) {
        $expectedHash = ($expectedLine -split '\s+')[0].Trim().ToUpperInvariant()
        $actualHash = (Get-FileHash -LiteralPath $exeSrc -Algorithm SHA256).Hash.ToUpperInvariant()
        if ($expectedHash -ne $actualHash) {
            throw "SHA-256 mismatch for anyMD-win-x64.exe! Expected $expectedHash, got $actualHash"
        }
        Write-Host "SHA-256 verified: $actualHash" -ForegroundColor Green
    }
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$filesToCopy = @(
    'anyMD-win-x64.exe',
    'Microsoft.Web.WebView2.Core.dll',
    'Microsoft.Web.WebView2.WinForms.dll',
    'WebView2Loader.dll'
)

foreach ($f in $filesToCopy) {
    $src = Join-Path $SourceDir $f
    if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $InstallDir $f) -Force
    }
}

$installedExe = Join-Path $InstallDir 'anyMD-win-x64.exe'
Write-Host "Installed AnyMD to $installedExe" -ForegroundColor Cyan

if ($CreateShortcut) {
    $startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
    $shortcutPath = Join-Path $startMenu 'AnyMD (Local-Only).lnk'
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $installedExe
    $shortcut.WorkingDirectory = $InstallDir
    $shortcut.Description = 'AnyMD Secure Local-Only Flat-File Database'
    $shortcut.Save()
    Write-Host "Created Start Menu shortcut: $shortcutPath" -ForegroundColor Green
}
