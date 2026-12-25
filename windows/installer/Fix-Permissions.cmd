@echo off
setlocal
set "APP=%~dp0WeiweiSub.exe"
if not exist "%APP%" (
  echo WeiweiSub.exe not found next to this script.
  pause
  exit /b 1
)
echo WeiweiSub - repairing storage folder permissions (one-time, UAC prompt)...
echo Configured folders: models / recordings / exports / videos (from settings.json).
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%APP%' -ArgumentList '--repair-permissions','--elevated','--target-user','%USERNAME%' -Verb RunAs -Wait"
if errorlevel 1 (
  echo Repair was cancelled or failed. You can also right-click WeiweiSub.exe and choose
  echo "Run as administrator" once, then use Model Center delete / export again.
) else (
  echo Done. You can now run WeiweiSub normally (no administrator needed).
)
pause
