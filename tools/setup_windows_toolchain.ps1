# WeiweiSub - one-click / idempotent Windows toolchain + runtime setup.
#
# Restores the pieces needed to build windows/ and the installer from scratch:
#   _toolchains/zig/ziglang/zig.exe          Zig 0.17.1 (Clang 22 + MinGW-w64 sysroot)
#   _toolchains/innosetup6/app/ISCC.exe      Inno Setup 6.4.3 compiler (extracted, no install)
#   _toolchains/innoextract/innoextract.exe  used to extract the Inno installer
#   _toolchains/innosetup6/app/Languages/ChineseSimplified.isl  (Chinese wizard UI)
#   _third/win/{bin,sherpa,ortgenai,webview2} runtimes (see tools/stage_win_runtimes.py)
#   _third/win/hello/out/*                   smoke-test binaries (with -Verify)
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\setup_windows_toolchain.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\setup_windows_toolchain.ps1 -Force
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\setup_windows_toolchain.ps1 -Verify
#
# Notes:
#  * ExecutionPolicy Bypass is required on this machine (`& script.ps1` is blocked).
#  * Chinese mirrors are used for downloads because ziglang.org / GitHub /
#    pythonhosted are throttled to ~10-40 KB/s here; tools/dl_robust.py does
#    resumable parallel ranged downloads and falls back across mirrors.
#  * Safe to re-run: existing artifacts are skipped unless -Force.
param(
  [switch]$Force,
  [switch]$Verify,
  [switch]$SkipRuntimes
)
$ErrorActionPreference = 'Stop'
$Here = $PSScriptRoot
$Root = Split-Path -Parent $Here
$T = Join-Path $Root '_toolchains'
$D = Join-Path $Root '_downloads'
$W = Join-Path $Root '_third\win'
$DL = Join-Path $Here 'dl_robust.py'

$Py = 'D:\Program Files\Python313\python.exe'
if (-not (Test-Path $Py)) {
  $cmd = Get-Command python -ErrorAction SilentlyContinue
  if ($cmd) { $Py = $cmd.Source }
}
if (-not (Test-Path $Py)) { throw 'Python 3 not found; install Python 3.13 or edit $Py in this script.' }

foreach ($d in @($T, $D, $W, (Join-Path $T '_dl'), (Join-Path $T 'zig-cache\global'),
                 (Join-Path $T 'zig-cache\local'), (Join-Path $T 'tmp'),
                 (Join-Path $T 'innosetup6'), (Join-Path $T 'innoextract'))) {
  New-Item -ItemType Directory -Force -Path $d | Out-Null
}

function Write-Step([string]$msg) { Write-Host "`n== $msg ==" -ForegroundColor Cyan }

function Get-Robust {
  param(
    [Parameter(Mandatory = $true)][string]$Out,
    [Parameter(Mandatory = $true)][string[]]$Urls,
    [string]$Sha = '',
    [switch]$Single,
    [int]$Threads = 16,
    [int]$Chunk = 524288
  )
  if ((Test-Path $Out) -and ((Get-Item $Out).Length -gt 0) -and (-not $Force)) {
    Write-Host "  [skip] $Out ($((Get-Item $Out).Length) bytes)"
    return
  }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Out) | Out-Null
  $a = @($DL, $Out) + $Urls
  if ($Sha) { $a += @('--sha256', $Sha) }
  if ($Single) { $a += '--single' } else { $a += @('--threads', "$Threads", '--chunk', "$Chunk") }
  & $Py @a
  if ($LASTEXITCODE -ne 0) { throw "download failed: $Out" }
}

function Expand-Zip([string]$Zip, [string]$Dest) {
  New-Item -ItemType Directory -Force -Path $Dest | Out-Null
  & $Py -c "import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" $Zip $Dest
  if ($LASTEXITCODE -ne 0) { throw "zip extraction failed: $Zip" }
}

# ---------------------------------------------------------------------------
Write-Step '1/5 Zig 0.17.1 compiler'
# ---------------------------------------------------------------------------
$zigExe = Join-Path $T 'zig\ziglang\zig.exe'
if ($Force -or -not (Test-Path $zigExe)) {
  $zigWhl = Join-Path $T '_dl\ziglang-0.17.1-py3-none-win_amd64.whl'
  $zigSha = '69c3dfc3aff6a297ec4017aa904782c0e450eb988982d7f675d83edce27526fb'
  $zigMirrors = @(
    "https://mirrors.cloud.tencent.com/pypi/packages/c8/6c/2013114fa780f0cf490cdc98bdd5bf7dce706a5dbd86e50ec4132cf7d4b1/ziglang-0.17.1-py3-none-win_amd64.whl",
    "https://mirrors.aliyun.com/pypi/packages/c8/6c/2013114fa780f0cf490cdc98bdd5bf7dce706a5dbd86e50ec4132cf7d4b1/ziglang-0.17.1-py3-none-win_amd64.whl",
    "https://repo.huaweicloud.com/repository/pypi/packages/c8/6c/2013114fa780f0cf490cdc98bdd5bf7dce706a5dbd86e50ec4132cf7d4b1/ziglang-0.17.1-py3-none-win_amd64.whl"
  )
  if (-not (Test-Path $zigWhl) -or $Force) {
    Get-Robust -Out $zigWhl -Urls $zigMirrors -Sha $zigSha -Threads 24 -Chunk 262144
  }
  if (Test-Path (Join-Path $T 'zig')) { Remove-Item (Join-Path $T 'zig') -Recurse -Force }
  Expand-Zip -Zip $zigWhl -Dest (Join-Path $T 'zig')
  if (-not (Test-Path $zigExe)) { throw "Zig extraction did not produce $zigExe" }
} else {
  Write-Host "  [skip] $zigExe"
}
$zigVer = & $zigExe version
if ($LASTEXITCODE -ne 0) { throw 'zig.exe does not run' }
Write-Host "  zig version: $zigVer"

# ---------------------------------------------------------------------------
Write-Step '2/5 Inno Setup 6.4.3 compiler (extracted, not installed)'
# ---------------------------------------------------------------------------
$iscc = Join-Path $T 'innosetup6\app\ISCC.exe'
$innoExtract = Join-Path $T 'innoextract\innoextract.exe'
if ($Force -or -not (Test-Path $iscc)) {
  $innoExe = Join-Path $D 'innosetup-6.4.3.exe'
  if (-not (Test-Path $innoExe) -or $Force) {
    Get-Robust -Out $innoExe -Urls @(
      "https://gh-proxy.com/https://github.com/jrsoftware/issrc/releases/download/is-6_4_3/innosetup-6.4.3.exe",
      "https://github.com/jrsoftware/issrc/releases/download/is-6_4_3/innosetup-6.4.3.exe"
    ) -Threads 8 -Chunk 262144
  }
  if (-not (Test-Path $innoExtract) -or $Force) {
    $ieZip = Join-Path $D 'innoextract670.zip'
    if (-not (Test-Path $ieZip)) {
      $ieZip = Join-Path $T '_dl\innoextract-1.9-windows.zip'
      Get-Robust -Out $ieZip -Urls @(
        "https://gh-proxy.com/https://github.com/dscharrer/innoextract/releases/download/1.9/innoextract-1.9-windows.zip",
        "https://github.com/dscharrer/innoextract/releases/download/1.9/innoextract-1.9-windows.zip"
      ) -Threads 4 -Chunk 131072
    }
    Expand-Zip -Zip $ieZip -Dest (Join-Path $T 'innoextract')
    if (-not (Test-Path $innoExtract)) { throw 'innoextract extraction failed' }
  }
  if (Test-Path (Join-Path $T 'innosetup6')) { Remove-Item (Join-Path $T 'innosetup6') -Recurse -Force }
  & $innoExtract -d (Join-Path $T 'innosetup6') $innoExe
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $iscc)) { throw 'innoextract failed to produce ISCC.exe' }
} else {
  Write-Host "  [skip] $iscc"
}
Write-Host "  ISCC: $iscc"

# Chinese wizard UI (Inno 6.4.3 ships no Chinese translation). Optional: if the
# download fails, the installer falls back to English.
$isl = Join-Path $T 'innosetup6\app\Languages\ChineseSimplified.isl'
if (-not (Test-Path $isl)) {
  try {
    Get-Robust -Out $isl -Single -Urls @(
      "https://gh-proxy.com/https://raw.githubusercontent.com/jrsoftware/issrc/is-6_4_3/Files/Languages/Unofficial/ChineseSimplified.isl"
    )
    Write-Host "  ChineseSimplified.isl: $((Get-Item $isl).Length) bytes"
  } catch {
    Write-Warning "ChineseSimplified.isl not fetched (English UI only): $($_.Exception.Message)"
  }
} else {
  Write-Host "  [skip] $isl ($((Get-Item $isl).Length) bytes)"
}

# ---------------------------------------------------------------------------
Write-Step '3/5 Runtime payloads -> _third/win (ffmpeg, sherpa, ortgenai, webview2)'
# ---------------------------------------------------------------------------
if (-not $SkipRuntimes) {
  $stage = Join-Path $Here 'stage_win_runtimes.py'
  $sa = @($stage)
  if ($Force) { $sa += '--force' }
  & $Py @sa
  if ($LASTEXITCODE -ne 0) { Write-Warning 'Some runtime payloads are missing; see [MISSING] lines above.' }
} else {
  Write-Host '  [skip] -SkipRuntimes'
}

# ---------------------------------------------------------------------------
Write-Step '4/5 Verify toolchain'
# ---------------------------------------------------------------------------
$wv = Join-Path $W 'webview2\WebView2.h'
$wvLoader = Join-Path $W 'webview2\WebView2Loader.dll'
$ff = Join-Path $W 'bin\ffmpeg.exe'
$sherpaDll = Join-Path $W 'sherpa\bin\sherpa-onnx-c-api.dll'
$genaiDll = Join-Path $W 'ortgenai\bin\onnxruntime-genai.dll'
$ortDll = Join-Path $W 'ortgenai\bin\onnxruntime.dll'
foreach ($p in @($zigExe, $iscc, $wv, $wvLoader, $ff, $sherpaDll, $genaiDll, $ortDll)) {
  if (Test-Path $p) {
    $v = ''
    if ($p -match '\.dll$|\.exe$') { try { $v = (Get-Item $p).VersionInfo.FileVersion } catch { } }
    Write-Host ("  [ok] {0}  {1:N0} bytes  {2}" -f $p, (Get-Item $p).Length, $v)
  } else {
    Write-Host "  [MISSING] $p" -ForegroundColor Yellow
  }
}
if (Test-Path $ff) {
  & $ff -hide_banner -filters 2>&1 | Select-String -Pattern ' subtitles | ass ' | ForEach-Object { "  ffmpeg filter: $($_.Line.Trim())" }
}

# ---------------------------------------------------------------------------
Write-Step '5/5 Smoke tests (optional -Verify)'
# ---------------------------------------------------------------------------
if ($Verify) {
  $builder = Join-Path $W 'hello\build_hello.ps1'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $builder -Only console
  if ($LASTEXITCODE -ne 0) { throw 'hello console build failed' }
  & (Join-Path $W 'hello\out\hello_console.exe')
  if ($LASTEXITCODE -ne 0) { throw 'hello console run failed' }
  Write-Host '  (See docs/WINDOWS_TOOLCHAIN.md for the full verification matrix: GUI, WebView2, Inno, GenAI, sherpa.)'
} else {
  Write-Host '  [skip] pass -Verify to build+run hello_console (cold Zig cache takes ~40-90 s)'
}

# ---------------------------------------------------------------------------
Write-Host ''
Write-Host 'Toolchain paths:' -ForegroundColor Green
Write-Host "  Zig      : $zigExe"
Write-Host "  ISCC     : $iscc"
Write-Host "  ffmpeg   : $ff"
Write-Host "  sherpa   : $(Join-Path $W 'sherpa')"
Write-Host "  ortgenai : $(Join-Path $W 'ortgenai')"
Write-Host "  webview2 : $(Join-Path $W 'webview2')"
Write-Host "  build ex : powershell -NoProfile -ExecutionPolicy Bypass -File windows\build.ps1"
Write-Host "  hello    : powershell -NoProfile -ExecutionPolicy Bypass -File $((Join-Path $W 'hello\build_hello.ps1'))"
Write-Host 'Done. See docs\WINDOWS_TOOLCHAIN.md for usage, flags and sandbox caveats.'
