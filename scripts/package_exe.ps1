$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "1. Building Vite production bundle..."
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$releaseDir = Join-Path $root 'release'
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
$zipPath = Join-Path $releaseDir 'dist.zip'
$exePath = Join-Path $releaseDir 'anyMD-win-x64.exe'

if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
if (Test-Path $exePath) { Remove-Item $exePath -Force }

Write-Host "2. Compressing dist/ into embedded resource..."
Compress-Archive -Path (Join-Path $root 'dist\*') -DestinationPath $zipPath -Force

$wvCache = Join-Path $root 'desktop-host\.webview2-cache'
$wvExtract = Join-Path $wvCache '1.0.2903.40'
$wvCore = Join-Path $wvExtract 'lib\net462\Microsoft.Web.WebView2.Core.dll'
$wvForms = Join-Path $wvExtract 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
$wvLoader = Join-Path $wvExtract 'runtimes\win-x64\native\WebView2Loader.dll'

if (-not (Test-Path $wvForms)) {
  Write-Host "2b. Downloading Microsoft.Web.WebView2 1.0.2903.40..."
  New-Item -ItemType Directory -Force -Path $wvCache | Out-Null
  $nupkg = Join-Path $wvCache 'Microsoft.Web.WebView2.1.0.2903.40.zip'
  Invoke-WebRequest -Uri 'https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40' -OutFile $nupkg -UseBasicParsing
  Expand-Archive -Path $nupkg -DestinationPath $wvExtract -Force
}

$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
  throw "csc.exe not found at $csc"
}

Write-Host "3. Compiling standalone Windows GUI .exe (WinExe)..."
& $csc /nologo /optimize+ /target:winexe /platform:x64 `
  "/out:$exePath" `
  "/resource:$zipPath,anymd.dist.zip" `
  /reference:System.IO.Compression.dll `
  /reference:System.IO.Compression.FileSystem.dll `
  /reference:System.Windows.Forms.dll `
  /reference:System.Drawing.dll `
  "/reference:$wvCore" `
  "/reference:$wvForms" `
  (Join-Path $root 'desktop-host\Program.cs')

if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Remove-Item $zipPath -Force

Copy-Item $wvCore $releaseDir -Force
Copy-Item $wvForms $releaseDir -Force
Copy-Item $wvLoader $releaseDir -Force

$info = Get-Item $exePath
Write-Host ("Built {0} ({1} bytes)" -f $info.FullName, $info.Length)
