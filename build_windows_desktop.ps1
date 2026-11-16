# Create a local Windows distribution. MUST RUN ON WINDOWS; not cross-compiled.
# This is an onedir build, so static assets ship with the native program.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path 'static\branding\smd-logo.png') -or -not (Test-Path 'static\branding\smd-icon.ico')) { throw 'Approved logo missing. Restore static\branding assets from the SMD release or use install_smd_brand_windows.ps1 with a new approved file.' }
if (-not (Test-Path '.venv\Scripts\python.exe')) { py -3 -m venv .venv }
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
& $python -m pip install -r requirements-desktop.txt 'pyinstaller>=6,<7'
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' }
& $python -m PyInstaller --noconfirm --clean --onedir --windowed `
  --name SMD-Jewellery-ERP --icon 'static\branding\smd-icon.ico' `
  --add-data 'static:static' `
  --collect-all webview `
  --hidden-import uvicorn.loops.auto --hidden-import uvicorn.loops.asyncio `
  --hidden-import uvicorn.protocols.http.auto --hidden-import uvicorn.protocols.http.h11_impl `
  --hidden-import uvicorn.lifespan.on `
  desktop.py
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed' }
Write-Host 'Executable: dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe'
Write-Host 'Test login, backups, photos and physical devices on a Windows workstation.'
