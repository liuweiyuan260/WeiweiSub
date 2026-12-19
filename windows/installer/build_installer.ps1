# Build the WeiweiSub Windows installer with Inno Setup (ISCC).
# Expects windows\dist\app to be staged by ..\build.ps1 first.
# Usage: powershell -ExecutionPolicy Bypass -File windows\installer\build_installer.ps1
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$win = Split-Path -Parent $here
$repo = Split-Path -Parent $win
$dist = Join-Path $win 'dist'
$app = Join-Path $dist 'app'
$iss = Join-Path $here 'WeiweiSub.iss'
# Version comes from #define MyAppVersion in WeiweiSub.iss (single source of truth).
$ver = '1.1.0'
if (Test-Path -LiteralPath $iss) {
  $m = Select-String -LiteralPath $iss -Pattern '#define\s+MyAppVersion\s+"([^"]+)"' | Select-Object -First 1
  if ($m -and $m.Matches.Count -gt 0) { $ver = $m.Matches[0].Groups[1].Value }
}
$setupName = "WeiweiSub-Setup-$ver.exe"
$setupOut = Join-Path $dist $setupName

if (-not (Test-Path -LiteralPath (Join-Path $app 'WeiweiSub.exe'))) {
  throw "staged app not found at $app; run windows\build.ps1 first"
}
$qwen = Join-Path $app 'resources\models\qwen\cpu\text.onnx'
if (-not (Test-Path -LiteralPath $qwen)) { Write-Warning 'Qwen model missing from staged app (setup will not include Qwen)' }

$iscc = $null
foreach ($c in @(
  (Join-Path $repo '_toolchains\innosetup6\app\ISCC.exe'),
  (Join-Path $repo '_toolchains\inno643\app\ISCC.exe'),
  (Join-Path $repo '_toolchains\innosetup\ISCC.exe'),
  'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
  'C:\Program Files\Inno Setup 6\ISCC.exe'
)) { if (Test-Path -LiteralPath $c) { $iscc = $c; break } }
if (-not $iscc) {
  $cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
  if ($cmd) { $iscc = $cmd.Source }
}
if (-not $iscc) { throw 'ISCC.exe (Inno Setup 6) not found. Install Inno Setup or set up _toolchains\innosetup6.' }
Write-Host "ISCC: $iscc"

# Wizard languages: English always; add Chinese if the translation is present.
$langsDir = Join-Path $here 'langs'
$cn = Join-Path $langsDir 'ChineseSimplified.isl'
$langsIss = Join-Path $here 'langs.iss'
$lines = @('[Languages]', 'Name: "english"; MessagesFile: "compiler:Default.isl"')
if (Test-Path -LiteralPath $cn) {
  $lines += 'Name: "chinesesimplified"; MessagesFile: "langs\ChineseSimplified.isl"'
  Write-Host 'wizard languages: English + ChineseSimplified'
} else {
  Write-Host 'wizard languages: English (ChineseSimplified.isl not present)'
}
Set-Content -LiteralPath $langsIss -Value ($lines -join "`r`n") -Encoding ASCII

# Remove any previous output first: a stale 600 MB setup.exe may still be locked
# by a scanner for a moment, and ISCC cannot overwrite it in that case.
if (Test-Path -LiteralPath $setupOut) {
  for ($i = 0; $i -lt 10; $i++) {
    try { Remove-Item -LiteralPath $setupOut -Force -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 800 }
  }
}
$t0 = Get-Date
Write-Host 'compiling installer (this packs ~900 MB, may take a few minutes) ...'
& $iscc /Qp $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC failed (exit $LASTEXITCODE)" }
if (-not (Test-Path -LiteralPath $setupOut)) { throw "installer not produced: $setupOut" }
$f = Get-Item -LiteralPath $setupOut
$hash = (Get-FileHash -LiteralPath $setupOut -Algorithm SHA256).Hash.ToLower()
Write-Host ("-- installer: {0} ({1:N1} MB) in {2:N0}s" -f $f.FullName, ($f.Length / 1MB), ((Get-Date) - $t0).TotalSeconds) -ForegroundColor Green
Write-Host ("   sha256: {0}" -f $hash)
$shaFile = Join-Path $dist ("WeiweiSub-Setup-$ver.sha256")
Set-Content -LiteralPath $shaFile -Value ("{0}  {1}" -f $hash, $setupName) -Encoding ASCII
Write-Host "   written: $shaFile"

# Verify the payload with innoextract when available (count + forbidden entries).
$ie = Join-Path $repo '_toolchains\innoextract\innoextract.exe'
if (Test-Path -LiteralPath $ie) {
  $evDir = Join-Path $dist 'evidence'
  New-Item -ItemType Directory -Force -Path $evDir | Out-Null
  $listFile = Join-Path $evDir 'installer_payload_list.txt'
  & $ie -l $setupOut 2>&1 | Out-File -LiteralPath $listFile -Encoding utf8
  $list = Get-Content -LiteralPath $listFile
  $bad = @($list | Select-String -Pattern '_tmp\\|\.pdb|\.part')
  $entries = @($list | Where-Object { $_ -match '^\s*-\s+"' })
  Write-Host ("   innoextract: {0} entries, forbidden(_tmp/pdb/part)={1}" -f $entries.Count, $bad.Count)
  if ($bad.Count -gt 0) { throw "installer payload contains forbidden entries: $($bad -join '; ')" }
}

# Publish to deliverables\ (lead collects there).
$deliver = Join-Path $repo 'deliverables'
if (Test-Path -LiteralPath $deliver) {
  Copy-Item -LiteralPath $setupOut -Destination (Join-Path $deliver $setupName) -Force
  Copy-Item -LiteralPath $shaFile -Destination (Join-Path $deliver ("WeiweiSub-Setup-$ver.sha256")) -Force
  Write-Host ("   copied to deliverables: {0}" -f (Join-Path $deliver $setupName))
}
