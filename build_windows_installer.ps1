# Build a ONE-TIME Windows installer from an already-built onedir executable.
# This step runs on the developer's Windows PC, not on each customer computer.
# The customer runs the resulting Setup.exe once, then uses a shortcut.
param([switch]$BuildDesktopFirst)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location $PSScriptRoot

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    throw 'Windows is required to produce the SMD Setup.exe.'
}

if ($BuildDesktopFirst) {
    & (Join-Path $PSScriptRoot 'build_windows_desktop.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'The Windows desktop build failed. Installer not created.' }
}

$exe = Join-Path $PSScriptRoot 'dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe'
$logo = Join-Path $PSScriptRoot 'dist\SMD-Jewellery-ERP\_internal\static\branding\smd-logo.png'
$script = Join-Path $PSScriptRoot 'installer\SMD-Jewellery-ERP.iss'
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw 'Build the desktop first: .\build_windows_desktop.ps1'
}
if (-not (Test-Path -LiteralPath $logo -PathType Leaf)) {
    throw 'Bundled branding missing. Installer creation blocked.'
}
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) {
    throw 'Inno Setup source file missing. Pull the latest SMD repository.'
}

# Detect the Inno Setup compiler (needed only on the packaging PC).
$candidates = @()
$cmd = Get-Command ISCC.exe -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1
if ($cmd) { $candidates += $cmd.Source }
foreach ($base in @($env:ProgramFiles, [Environment]::GetFolderPath('ProgramFilesX86'), $env:LOCALAPPDATA)) {
    if ($base) {
        foreach ($version in @('Inno Setup 7','Inno Setup 6')) {
            $candidates += (Join-Path $base ($version + '\ISCC.exe'))
            $candidates += (Join-Path $base ('Programs\' + $version + '\ISCC.exe'))
        }
    }
}
$compiler = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
    Select-Object -First 1
if (-not $compiler) {
    throw 'Inno Setup compiler not found. Install Inno Setup on the packaging PC, then run .\build_windows_installer.ps1 again. Customers do not need Inno Setup.'
}

Write-Host ('Building per-user installer with: ' + $compiler) -ForegroundColor Cyan
& $compiler '/Qp' $script
if ($LASTEXITCODE -ne 0) {
    throw ('Inno Setup compilation failed (exit code ' + $LASTEXITCODE + ').')
}

$setup = Join-Path $PSScriptRoot 'dist\installer\SMD-Jewellery-ERP-Setup.exe'
if (-not (Test-Path -LiteralPath $setup -PathType Leaf)) {
    throw ('Inno Setup reported success but setup EXE is missing: ' + $setup)
}
Write-Host ('Installer built: ' + $setup) -ForegroundColor Green
Write-Host ('SHA-256: ' + (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash)
Write-Host 'Run Setup.exe once per computer. Launch later from the Start Menu.'
Write-Host 'Uninstall from Windows Installed Apps; stock and photos remain in the separate local data folder.'
Write-Warning 'This is an unsigned developer build, not a customer-ready, licence-gated release.'
