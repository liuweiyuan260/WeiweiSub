param(
    [ValidateSet("Debug", "Release")]
    [string]$Variant = "Debug",
    [switch]$SkipQwen,
    [switch]$Offline,
    [switch]$Install,
    [string]$Port = ""
)

# WeiweiSub Android build wrapper. Reuses the workspace android-dev toolchain:
#   JDK 21, Gradle 8.9, Android SDK 35, shared Gradle cache.
# Examples:
#   .\scripts\build.ps1 -Variant Debug -SkipQwen -Offline      # fast shell build (no 755 MB Qwen)
#   .\scripts\build.ps1 -Variant Release                       # full release APK with bundled Qwen
#   .\scripts\build.ps1 -Variant Debug -Install                # build + install on running emulator

$ErrorActionPreference = "Stop"
$devRoot = "D:\Documents\deepseek-harness\default-workspace\android-dev"
$env:JAVA_HOME = Join-Path $devRoot "jdk-21"
$env:ANDROID_HOME = Join-Path $devRoot "sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:ANDROID_USER_HOME = Join-Path $devRoot "android-home"
$env:ANDROID_AVD_HOME = Join-Path $devRoot "avd"
$env:GRADLE_USER_HOME = Join-Path $devRoot "gradle-home"
$env:TEMP = Join-Path $devRoot "tmp"
$env:TMP = $env:TEMP
$env:PATH = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\emulator;$env:PATH"

$project = Split-Path -Parent $PSScriptRoot
$gradle = Join-Path $devRoot "gradle-8.9\bin\gradle.bat"
$task = if ($Variant -eq "Debug") { ":app:assembleDebug" } else { ":app:assembleRelease" }
$argsList = @($task, "--console=plain")
if ($SkipQwen) { $argsList += "-PskipQwen=true" }
if ($Offline) { $argsList += "--offline" }

Push-Location $project
try {
    & $gradle @argsList
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[weiweiSub] Gradle build FAILED (exit $LASTEXITCODE)"
        exit $LASTEXITCODE
    }
} finally {
    Pop-Location
}

$apk = if ($Variant -eq "Debug") {
    Join-Path $project "app\build\outputs\apk\debug\app-debug.apk"
} else {
    Join-Path $project "app\build\outputs\apk\release\app-release.apk"
}
if (-not (Test-Path $apk)) {
    Write-Host "[weiweiSub] APK not found: $apk"
    exit 1
}
$size = (Get-Item $apk).Length
$sha = (Get-FileHash $apk -Algorithm SHA256).Hash.ToLower()
Write-Host ""
Write-Host "[weiweiSub] built: $apk"
Write-Host "[weiweiSub] size : $([math]::Round($size/1MB,1)) MB ($size bytes)"
Write-Host "[weiweiSub] sha256: $sha"

if ($Variant -eq "Release") {
    $deliverables = Join-Path (Split-Path -Parent $project) "deliverables"
    New-Item -ItemType Directory -Force -Path $deliverables | Out-Null
    $dest = Join-Path $deliverables "WeiweiSub-1.0.2.apk"
    Copy-Item $apk $dest -Force
    Write-Host "[weiweiSub] deliverable: $dest"
}

if ($Install) {
    $adb = Join-Path $env:ANDROID_HOME "platform-tools\adb.exe"
    & $adb install -r $apk
    if ($LASTEXITCODE -ne 0) { Write-Host "[weiweiSub] adb install failed"; exit $LASTEXITCODE }
    $pkg = if ($Variant -eq "Debug") { "com.weiweisu.app.debug" } else { "com.weiweisu.app" }
    & $adb shell am force-stop $pkg
    $amArgs = @("-n", "$pkg/com.weiweisu.app.MainActivity")
    if ($Port -ne "") { $amArgs += @("--ei", "port", $Port) }
    & $adb shell am start @amArgs
}
