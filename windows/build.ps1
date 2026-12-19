# WeiweiSub Windows build script.
# Compiles the C++20 host with Zig (bundled MinGW-w64), stages the app directory
# (web/, resources/, runtime DLLs, Qwen model) and optionally builds the Inno Setup installer.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File windows\build.ps1            # exe + staging
#   powershell -ExecutionPolicy Bypass -File windows\build.ps1 -NoStage   # exe only (fast dev loop)
#   powershell -ExecutionPolicy Bypass -File windows\build.ps1 -Installer # exe + staging + setup.exe
param(
  [switch]$NoStage,
  [switch]$Installer,
  [switch]$Clean
)

$ErrorActionPreference = 'Stop'
$win = $PSScriptRoot
$repo = Split-Path -Parent $win
$proj = $repo
$stage = Join-Path $win 'dist\app'
$res = Join-Path $stage 'resources'

function Find-First($paths) {
  foreach ($p in $paths) { if ($p -and (Test-Path -LiteralPath $p)) { return (Resolve-Path -LiteralPath $p).Path } }
  return $null
}

function Copy-IfChanged([string]$src, [string]$dst) {
  if (-not (Test-Path -LiteralPath $src)) { return $false }
  $srcItem = Get-Item -LiteralPath $src
  if (Test-Path -LiteralPath $dst) {
    $dstItem = Get-Item -LiteralPath $dst
    if ($dstItem.Length -eq $srcItem.Length -and $dstItem.LastWriteTimeUtc -ge $srcItem.LastWriteTimeUtc) { return $true }
  }
  $dir = Split-Path -Parent $dst
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  Copy-Item -LiteralPath $src -Destination $dst -Force
  return $true
}

function Link-Or-Copy([string]$src, [string]$dst) {
  if (-not (Test-Path -LiteralPath $src)) { return $false }
  $srcItem = Get-Item -LiteralPath $src
  if (Test-Path -LiteralPath $dst) {
    $dstItem = Get-Item -LiteralPath $dst
    if ($dstItem.Length -eq $srcItem.Length) { return $true }
    Remove-Item -LiteralPath $dst -Force
  }
  $dir = Split-Path -Parent $dst
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  try {
    New-Item -ItemType HardLink -Path $dst -Target $src -ErrorAction Stop | Out-Null
  } catch {
    Copy-Item -LiteralPath $src -Destination $dst -Force
  }
  return $true
}

Write-Host '== WeiweiSub Windows build ==' -ForegroundColor Cyan

# --- toolchain ---
$zig = Find-First @(
  (Join-Path $proj '_toolchains\zig\ziglang\zig.exe'),
  (Join-Path $proj '_toolchains\zig\zig.exe'),
  (Join-Path $win '_toolchains\zig\ziglang\zig.exe')
)
if (-not $zig) {
  $cmd = Get-Command zig -ErrorAction SilentlyContinue
  if ($cmd) { $zig = $cmd.Source }
}
if (-not $zig) {
  throw "Zig not found. Run tools\setup_windows_toolchain.ps1 or set ZIG env var; expected at $proj\_toolchains\zig\ziglang\zig.exe"
}
$env:ZIG_GLOBAL_CACHE_DIR = Join-Path $proj '_toolchains\zig-cache\global'
$env:ZIG_LOCAL_CACHE_DIR = Join-Path $proj '_toolchains\zig-cache\local'
$env:TEMP = Join-Path $proj '_toolchains\tmp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force -Path $env:ZIG_GLOBAL_CACHE_DIR, $env:ZIG_LOCAL_CACHE_DIR, $env:TEMP | Out-Null
Write-Host "zig: $zig ($(& $zig version))"

# --- sources ---
$srcs = @(
  'src\main.cpp', 'src\app.cpp', 'src\api.cpp', 'src\media.cpp',
  'src\asr.cpp', 'src\qwen.cpp', 'src\burn.cpp', 'src\models.cpp', 'src\storage.cpp'
) | ForEach-Object { Join-Path $win $_ }
foreach ($s in $srcs) { if (-not (Test-Path -LiteralPath $s)) { throw "missing source: $s" } }

New-Item -ItemType Directory -Force -Path $stage | Out-Null

if ($Clean) {
  Remove-Item -LiteralPath (Join-Path $stage 'WeiweiSub.exe') -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Join-Path $win 'build') -Recurse -Force -ErrorAction SilentlyContinue
}

$exeOut = Join-Path $stage 'WeiweiSub.exe'
$compileArgs = @(
  'c++', '-std=c++20', '-O2',
  '-DUNICODE', '-D_UNICODE', '-DWIN32_LEAN_AND_MEAN', '-DNOMINMAX',
  '-DWEBVIEW_MSWEBVIEW2_BUILTIN_IMPL=1', '-DWEBVIEW_MSWEBVIEW2_EXPLICIT_LINK=1',
  "-I$(Join-Path $win 'src')",
  "-I$(Join-Path $win 'third')",
  "-I$(Join-Path $win 'third\webview')",
  "-I$(Join-Path $win 'third\webview2')",
  "-I$(Join-Path $win 'third\sherpa')",
  '-Wl,--subsystem,windows'
) + $srcs + @(
  '-o', $exeOut,
  '-lws2_32', '-lwinhttp', '-lbcrypt', '-lole32', '-lshell32', '-lshlwapi',
  '-luser32', '-lgdi32', '-ladvapi32', '-lversion', '-ldwmapi', '-lcomdlg32',
  '-lwinmm', '-loleaut32', '-luuid', '-lcomctl32', '-luserenv'
)

$t0 = Get-Date
Write-Host '-- compiling C++20 host ...'
& $zig @compileArgs
if ($LASTEXITCODE -ne 0) { throw "compilation failed (exit $LASTEXITCODE)" }
$exeItem = Get-Item -LiteralPath $exeOut
Write-Host ("-- built {0} ({1:N0} bytes) in {2:N1}s" -f $exeItem.Name, $exeItem.Length, ((Get-Date) - $t0).TotalSeconds) -ForegroundColor Green

if ($NoStage) { Write-Host 'staging skipped (-NoStage)'; exit 0 }

# --- staging: web ---
Write-Host '-- staging resources ...'
# Clean dev leftovers that must never ship (stray user-data dirs, debug symbols).
foreach ($junk in @('_tmp', 'logs', 'data')) {
  $p = Join-Path $stage $junk
  if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction SilentlyContinue }
}
Get-ChildItem -LiteralPath $stage -Filter '*.pdb' -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
Get-ChildItem -LiteralPath $stage -Filter '*.log' -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
$web = Join-Path $repo 'web'
if (Test-Path -LiteralPath $web) {
  $dstWeb = Join-Path $stage 'web'
  if (Test-Path -LiteralPath $dstWeb) { Remove-Item -LiteralPath $dstWeb -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $dstWeb | Out-Null
  Copy-Item -Path (Join-Path $web '*') -Destination $dstWeb -Recurse -Force
  $n = (Get-ChildItem -LiteralPath $dstWeb -Recurse -File | Measure-Object).Count
  Write-Host "   web: $n files -> $dstWeb"
} else {
  Write-Warning "web/ not found at $web (UI will show placeholder)"
}

# --- staging: resources ---
New-Item -ItemType Directory -Force -Path $res | Out-Null
Copy-IfChanged (Join-Path $win 'resources\app.ico') (Join-Path $res 'app.ico') | Out-Null

# Official WebView2 loader (the webview lib prefers it when present next to the exe;
# the built-in loader remains as fallback).
$wvLoader = Find-First @(
  (Join-Path $proj '_third\win\webview2\runtimes\win-x64\native\WebView2Loader.dll'),
  (Join-Path $proj '_third\win\webview2\WebView2Loader.dll')
)
if ($wvLoader) {
  Copy-IfChanged $wvLoader (Join-Path $stage 'WebView2Loader.dll') | Out-Null
  Write-Host "   WebView2Loader: $wvLoader"
}

$reg = Find-First @((Join-Path $repo 'tools\model_registry.json'), (Join-Path $repo 'models\model_registry.json'))
if ($reg) { Copy-IfChanged $reg (Join-Path $res 'model_registry.json') | Out-Null }
else { Write-Warning 'model_registry.json not found; builtin model list will be used' }

# ffmpeg
$ffmpeg = Find-First @(
  (Join-Path $proj '_third\win\bin\ffmpeg.exe'),
  (Join-Path $proj '_third\win\ffmpeg.exe'),
  (Join-Path $proj '_toolchains\ffmpeg\ffmpeg.exe'),
  (Join-Path $env:USERPROFILE 'AppData\Roaming\Python\Python313\Scripts\ffmpeg.exe')
)
if ($ffmpeg) {
  Copy-IfChanged $ffmpeg (Join-Path $res 'ffmpeg.exe') | Out-Null
  Write-Host "   ffmpeg: $ffmpeg"
} else { Write-Warning 'ffmpeg.exe not found; burn-in/transcribe will not work' }

# silero VAD (bundled)
$vad = Find-First @(
  (Join-Path $proj '_third\win\models\silero_vad.onnx'),
  (Join-Path $proj '_third\win\silero_vad.onnx'),
  (Join-Path $proj '_models\vad\silero_vad.onnx'),
  (Join-Path $proj 'models\vad\silero_vad.onnx'),
  (Join-Path $proj 'models\silero_vad.onnx'),
  'D:\astrbot-voice-libs\sensevoice\silero_vad.onnx'
)
if ($vad) {
  Copy-IfChanged $vad (Join-Path $res 'models\silero_vad.onnx') | Out-Null
  Write-Host "   vad: $vad"
} else { Write-Warning 'silero_vad.onnx not found; ASR will not work' }

# --- ORT 1.32 (shared by sherpa-onnx and onnxruntime-genai) ---
# Both native runtimes load the SAME onnxruntime.dll in one process (Windows
# resolves dependencies by base name once loaded), so sherpa must work with
# ORT 1.32 as well. Verified: sherpa-onnx 2.0.1 + ORT 1.32 works for SenseVoice.
$ort32 = Find-First @(
  (Join-Path $proj '_third\win\ortgenai\bin\onnxruntime.dll'),
  (Join-Path $proj '_third\win\ortgenai\onnxruntime.dll'),
  (Join-Path $proj '_tools\py\onnxruntime\capi\onnxruntime.dll')
)
$ortShared = Find-First @(
  (Join-Path $proj '_third\win\ortgenai\bin\onnxruntime_providers_shared.dll'),
  (Join-Path $proj '_third\win\ortgenai\onnxruntime_providers_shared.dll'),
  (Join-Path $proj '_tools\py\onnxruntime\capi\onnxruntime_providers_shared.dll')
)

# sherpa-onnx runtime (c-api)
$sherpaSrc = $null
foreach ($d in @((Join-Path $proj '_third\win\sherpa'), (Join-Path $proj '_third\win\sherpa-onnx'), 'D:\astrbot-voice-libs\sherpa_onnx\lib')) {
  if (Test-Path -LiteralPath (Join-Path $d 'sherpa-onnx-c-api.dll')) { $sherpaSrc = $d; break }
}
if ($sherpaSrc -and $ort32) {
  Copy-IfChanged (Join-Path $sherpaSrc 'sherpa-onnx-c-api.dll') (Join-Path $res 'sherpa\sherpa-onnx-c-api.dll') | Out-Null
  Copy-IfChanged $ort32 (Join-Path $res 'sherpa\onnxruntime.dll') | Out-Null
  if ($ortShared) { Copy-IfChanged $ortShared (Join-Path $res 'sherpa\onnxruntime_providers_shared.dll') | Out-Null }
  Write-Host "   sherpa: $sherpaSrc + ORT 1.32 ($ort32)"
} elseif ($sherpaSrc) {
  Copy-IfChanged (Join-Path $sherpaSrc 'sherpa-onnx-c-api.dll') (Join-Path $res 'sherpa\sherpa-onnx-c-api.dll') | Out-Null
  Copy-IfChanged (Join-Path $sherpaSrc 'onnxruntime.dll') (Join-Path $res 'sherpa\onnxruntime.dll') | Out-Null
  Write-Warning 'ORT 1.32 not found; sherpa staged with its own onnxruntime.dll (Qwen may fail to load in-process)'
} else { Write-Warning 'sherpa-onnx runtime not found; ASR will not work' }

# onnxruntime-genai runtime + ORT 1.32
$genai = Find-First @(
  (Join-Path $proj '_third\win\ortgenai\bin\onnxruntime-genai.dll'),
  (Join-Path $proj '_third\win\ortgenai\onnxruntime-genai.dll'),
  (Join-Path $proj '_tools\py\onnxruntime_genai\onnxruntime-genai.dll')
)
if ($genai -and $ort32) {
  Copy-IfChanged $genai (Join-Path $res 'genai\onnxruntime-genai.dll') | Out-Null
  Copy-IfChanged $ort32 (Join-Path $res 'genai\onnxruntime.dll') | Out-Null
  if ($ortShared) { Copy-IfChanged $ortShared (Join-Path $res 'genai\onnxruntime_providers_shared.dll') | Out-Null }
  Write-Host "   genai: $genai + $ort32"
} else { Write-Warning 'onnxruntime-genai runtime not found; Qwen correction will be unavailable' }

# Qwen model (bundled with installer): all files from _models/qwen/cpu
$qwenSrc = Find-First @(
  (Join-Path $proj '_models\qwen\cpu'),
  (Join-Path $proj 'models\qwen\cpu')
)
$qwenDst = Join-Path $res 'models\qwen\cpu'
if ($qwenSrc) {
  New-Item -ItemType Directory -Force -Path $qwenDst | Out-Null
  $files = Get-ChildItem -LiteralPath $qwenSrc -File | Where-Object { $_.Name -notlike '*.part' }
  $total = 0
  foreach ($f in $files) {
    Link-Or-Copy $f.FullName (Join-Path $qwenDst $f.Name) | Out-Null
    $total += $f.Length
  }
  $required = @('genai_config.json','text.onnx','text.onnx.data','embedding.onnx','embedding.onnx.data','tokenizer.json','tokenizer_config.json','chat_template.jinja','config.json')
  $missing = $required | Where-Object { -not (Test-Path -LiteralPath (Join-Path $qwenDst $_)) }
  $qBytes = (Get-ChildItem -LiteralPath $qwenDst -File | Measure-Object -Property Length -Sum).Sum
  Write-Host ("   qwen: {0} files, {1:N1} MB -> {2}" -f $files.Count, ($qBytes / 1MB), $qwenDst)
  if ($missing) { Write-Warning ("qwen model incomplete, missing: " + ($missing -join ', ')) }
} else { Write-Warning 'Qwen model dir not found (_models/qwen/cpu); Qwen correction will be unavailable' }

# --- report ---
$stageSize = (Get-ChildItem -LiteralPath $stage -Recurse -File | Measure-Object -Property Length -Sum).Sum
Write-Host ("-- staged app: {0:N1} MB at {1}" -f ($stageSize / 1MB), $stage) -ForegroundColor Green

if ($Installer) {
  Write-Host '-- building installer ...'
  & (Join-Path $win 'installer\build_installer.ps1')
  if ($LASTEXITCODE -ne 0) { throw "installer build failed (exit $LASTEXITCODE)" }
}
