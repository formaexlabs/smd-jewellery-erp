; SMD Jewellery ERP — one-time per-user Windows installer.
; This installs the *built* PyInstaller onedir application, not Python or source.
; Per-customer white-label installer/tenant authorization is NOT implemented.
#define AppName "SMD Jewellery ERP"
#define AppVersion "1.4.0"
#define ExeName "SMD-Jewellery-ERP.exe"

[Setup]
AppId={{A4139E88-5164-43A1-B619-36CA816C6CF1}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=SMD Jewellery ERP
DefaultDirName={localappdata}\Programs\SMD Jewellery ERP
DefaultGroupName=SMD Jewellery ERP
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
UninstallDisplayIcon={app}\{#ExeName}
OutputDir=..\dist\installer
OutputBaseFilename=SMD-Jewellery-ERP-Setup
SetupIconFile=..\static\branding\smd-icon.ico
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
UsePreviousAppDir=yes
MinVersion=10.0

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: checkedonce

[Files]
Source: "..\dist\SMD-Jewellery-ERP\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autoprograms}\SMD Jewellery ERP"; Filename: "{app}\{#ExeName}"; WorkingDir: "{app}"
Name: "{autodesktop}\SMD Jewellery ERP"; Filename: "{app}\{#ExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#ExeName}"; Description: "Open SMD Jewellery ERP"; Flags: nowait postinstall skipifsilent

; The database and photos are stored outside {app}, under
; %LOCALAPPDATA%\SMD Jewellery ERP\. Never remove or alter that data from
; installer or uninstaller: app removal must not delete business records.
