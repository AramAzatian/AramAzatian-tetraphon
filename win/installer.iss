; Tetraphon — Windows installer: standalone app + VST3 plugin
[Setup]
AppName=Tetraphon
AppVersion=0.1
DefaultDirName={autopf}\Tetraphon
DefaultGroupName=Tetraphon
OutputBaseFilename=Tetraphon-Setup
ArchitecturesInstallIn64BitMode=x64compatible
ArchitecturesAllowed=x64compatible
PrivilegesRequired=admin
Compression=lzma2
SolidCompression=yes

[Files]
Source: "..\out\Tetraphon.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\out\Tetraphon.vst3\*"; DestDir: "{commoncf64}\VST3\Tetraphon.vst3"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Tetraphon"; Filename: "{app}\Tetraphon.exe"
Name: "{autodesktop}\Tetraphon"; Filename: "{app}\Tetraphon.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked

[Run]
Filename: "{app}\Tetraphon.exe"; Description: "Launch Tetraphon"; Flags: nowait postinstall skipifsilent
