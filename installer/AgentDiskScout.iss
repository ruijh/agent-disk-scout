#define MyAppName "Agent Disk Scout"
#define MyAppDisplayName "Agent Disk Scout (智能体 C 盘空间管家)"
#define MyAppVersion "1.0.1"
#define MyAppPublisher "Agent Disk Scout"
#define MyAppExeName "AgentDiskScout.exe"

[Setup]
AppId={{8F3B9C12-7E5A-4B21-A4D8-6C9120E8F1A4}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppDisplayName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\AgentDiskScout
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\dist
OutputBaseFilename=AgentDiskScout-Setup-{#MyAppVersion}
SetupIconFile=..\assets\app.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppDisplayName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式 (Create a desktop shortcut)"; GroupDescription: "附加选项 (Additional shortcuts):"

[Files]
Source: "..\dist\stage\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\stage\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\stage\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\stage\assets\*"; DestDir: "{app}\assets"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\dist\stage\src\*"; DestDir: "{app}\src"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\dist\stage\public\*"; DestDir: "{app}\public"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\dist\stage\runtime\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}\{#MyAppDisplayName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\assets\app.ico"
Name: "{autoprograms}\{#MyAppName}\卸载 {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\智能体 C 盘空间管家"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\assets\app.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "立即启动 {#MyAppDisplayName}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "taskkill.exe"; Parameters: "/F /IM AgentDiskScout.exe"; Flags: runhidden; RunOnceId: "KillLauncher"

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\AgentDiskScout\app-profile"
Type: dirifempty; Name: "{localappdata}\AgentDiskScout"
