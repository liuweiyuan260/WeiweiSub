; WeiweiSub Windows installer (Inno Setup 6.x)
; Per-user install to %LOCALAPPDATA%\Programs\WeiweiSub, no admin required.
; Bundles app + web/ + FFmpeg + sherpa-onnx + onnxruntime-genai + ORT 1.32 + Qwen3.5-0.8B.
; ASR models (SenseVoice/Paraformer/Whisper) are downloaded in-app from the model center.

#define MyAppName "WeiweiSub"
#define MyAppVersion "1.1.2"
#define MyAppPublisher "WeiweiSub"
#define MyAppURL "https://github.com/weiweisub"
#define MyAppExeName "WeiweiSub.exe"
#define MyAppId "{{7E5C7A7B-2F0B-4B58-9F1B-6E0B1A9D5C41}"

[Setup]
AppId={#MyAppId}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
VersionInfoVersion=1.1.2.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription=WeiweiSub 本地字幕工作台 安装程序
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion=1.1.2.0
; Per-user install, no administrator rights needed.
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\WeiweiSub
DefaultGroupName=WeiweiSub
DisableProgramGroupPage=yes
DisableDirPage=no
AllowNoIcons=yes
; Windows 10 1809+ / Windows 11 (WebView2 Runtime required at runtime).
MinVersion=10.0.17763
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=WeiweiSub-Setup-{#MyAppVersion}
SetupIconFile=..\resources\app.ico
UninstallDisplayIcon={app}\resources\app.ico
UninstallDisplayName={#MyAppName} {#MyAppVersion}
; Compress with LZMA2 fast while keeping solid compression off (the Qwen ONNX
; data compresses ~30-50%; ffmpeg ~55%). Build with TEMP/TMP on a roomy drive.
Compression=lzma2/fast
SolidCompression=no
LZMAUseSeparateProcess=yes
WizardStyle=modern
ShowLanguageDialog=auto
; Close a running WeiweiSub gracefully on upgrade/install (WM_CLOSE).
CloseApplications=yes
RestartApplications=no
AppMutex=Local\WeiweiSub.SingleInstance
SetupLogging=yes
; Keep the install clean: uninstaller removes app files; user data under
; %LOCALAPPDATA%\WeiweiSub and Documents/Videos outputs are preserved.

; Wizard language(s): written by build_installer.ps1 (English + Chinese when the
; translation is present in installer\langs). Default: English.
#include "langs.iss"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "quicklaunchicon"; Description: "{cm:CreateQuickLaunchIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked; OnlyBelowVersion: 6.1

[Files]
; Whole staged app: WeiweiSub.exe, WebView2Loader.dll, web/, resources/ (ffmpeg, sherpa, genai, Qwen model, VAD, registry, icon)
Source: "..\dist\app\*"; DestDir: "{app}"; Excludes: "_tmp\*,*.pdb,*.log,*.part"; Flags: ignoreversion recursesubdirs createallsubdirs
; Optional Chinese translation files (if downloaded by build_installer.ps1)
Source: "langs\*.isl"; DestDir: "{app}\langs"; Flags: ignoreversion skipifsourcedoesntexist
; One-click elevated repair for existing custom storage folders (e.g. D:\WeiweiSub).
Source: "Fix-Permissions.cmd"; DestDir: "{app}"; Flags: ignoreversion

[Dirs]
; Per-user app data: create with Modify for Users so model download/delete and
; exports work without running as administrator even if the drive root is
; read-only for normal users.
Name: "{localappdata}\WeiweiSub"; Permissions: users-modify; Flags: uninsneveruninstall
Name: "{localappdata}\WeiweiSub\models"; Permissions: users-modify; Flags: uninsneveruninstall
Name: "{localappdata}\WeiweiSub\media"; Permissions: users-modify; Flags: uninsneveruninstall
Name: "{localappdata}\WeiweiSub\exports"; Permissions: users-modify; Flags: uninsneveruninstall
Name: "{localappdata}\WeiweiSub\videos"; Permissions: users-modify; Flags: uninsneveruninstall

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\resources\app.ico"; Comment: "WeiweiSub 本地字幕工作台"
Name: "{group}\卸载 {#MyAppName}"; Filename: "{uninstallexe}"; IconFilename: "{app}\resources\app.ico"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\resources\app.ico"; Tasks: desktopicon
Name: "{userappdata}\Microsoft\Internet Explorer\Quick Launch\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\resources\app.ico"; Tasks: quicklaunchicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; Ensure the app (and any running ffmpeg child) is gone before removing files.
Filename: "{sys}\taskkill.exe"; Parameters: "/IM {#MyAppExeName} /F"; Flags: runhidden; RunOnceId: "KillWeiweiSub"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\web"
Type: filesandordirs; Name: "{app}\resources"
Type: filesandordirs; Name: "{app}\langs"

[Code]
function WebView2RuntimeInstalled(): Boolean;
var
  v: String;
begin
  Result := False;
  if RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', v) and (v <> '') then
    Result := True
  else if RegQueryStringValue(HKCU, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', v) and (v <> '') then
    Result := True
  else if RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', v) and (v <> '') then
    Result := True;
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if not WebView2RuntimeInstalled() then
  begin
    MsgBox('未检测到 Microsoft Edge WebView2 运行时。' + #13#10 +
           'WeiweiSub 的界面需要 WebView2 才能显示（Windows 11 通常已内置）。' + #13#10 +
           '安装完成后请先安装 WebView2 Runtime（https://developer.microsoft.com/microsoft-edge/webview2/），再启动 WeiweiSub。' + #13#10 +
           '仍可继续完成安装。', mbInformation, MB_OK);
  end;
end;

// One-time ACL repair after install: grants the current user Modify on the
// configured storage folders (e.g. D:\WeiweiSub) so deleting models / replacing
// exports works without "Run as administrator". Uses a single UAC prompt; if the
// user cancels, installation still succeeds and the app can repair on first run.
procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  Params: String;
begin
  if CurStep = ssPostInstall then
  begin
    Params := '--repair-permissions --elevated --data-dir "' +
              ExpandConstant('{localappdata}\WeiweiSub') +
              '" --target-user "' + ExpandConstant('{username}') + '"';
    if not ShellExec('runas', ExpandConstant('{app}\WeiweiSub.exe'), Params,
                     ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated,
                     ResultCode) then
    begin
      Log('Storage permission repair skipped or UAC cancelled; app will retry on first launch.');
    end
    else
    begin
      Log('Storage permission repair exit code: ' + IntToStr(ResultCode));
    end;
  end;
end;
