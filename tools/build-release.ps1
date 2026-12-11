<#
  OSMO PROJECT — prepares a clean copy of the plugin for packaging (.ccx).

  Copies ONLY the files the plugin needs at runtime into
  dist\OSMO-PROJECT-<version>\  (no tests, tools, docs or dev settings).
  Then load that folder in the UXP Developer Tool and use "Package".

  Usage (from the project folder):
    powershell -ExecutionPolicy Bypass -File tools\build-release.ps1
#>
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content (Join-Path $root "manifest.json") -Raw | ConvertFrom-Json
$version = $manifest.version
$out = Join-Path $root ("dist\OSMO-PROJECT-" + $version)

# Only runtime files go into the package.
$include = @("manifest.json", "index.html", "LICENSE", "src", "styles")

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Path $out | Out-Null
foreach ($item in $include) {
  $src = Join-Path $root $item
  if (-not (Test-Path $src)) { throw "Missing: $item" }
  Copy-Item $src -Destination $out -Recurse
}

# Release build: no diagnostics in the UI.
$cfg = Join-Path $out "src\config.js"
$cfgText = [IO.File]::ReadAllText($cfg)
if ($cfgText -notmatch '\{ debug: true \}') { throw "src\config.js: '{ debug: true }' not found" }
$cfgText = $cfgText -replace '\{ debug: true \}', '{ debug: false }'
[IO.File]::WriteAllText($cfg, $cfgText, (New-Object Text.UTF8Encoding $false))

# Sanity check: every <script src> in index.html must exist in the copy.
$html = Get-Content (Join-Path $out "index.html") -Raw
$missing = @()
foreach ($m in [regex]::Matches($html, '<script[^>]+src="([^"]+)"')) {
  $rel = $m.Groups[1].Value -replace '/', '\'
  if (-not (Test-Path (Join-Path $out $rel))) { $missing += $m.Groups[1].Value }
}
if ($missing.Count) { throw ("index.html references missing files: " + ($missing -join ", ")) }

$files = Get-ChildItem $out -Recurse -File
$kb = [math]::Round((($files | Measure-Object Length -Sum).Sum) / 1KB, 1)
Write-Host ""
Write-Host "OK  OSMO PROJECT $version ready to package:" -ForegroundColor Green
Write-Host "    $out"
Write-Host "    $($files.Count) files, $kb KB"
Write-Host ""
Write-Host "Next: UXP Developer Tool > Add Plugin > choose manifest.json in that folder > ... > Package"
