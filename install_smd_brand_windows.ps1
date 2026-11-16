# One-time branding step for the offline Windows desktop application.
# The actual mark comes from SMD's supplied file or the official SMD website.
param([string]$LogoFile = '')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv\Scripts\python.exe')) { py -3 -m venv .venv }
$python=Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
& $python -m pip install 'Pillow>=11,<13'
if ($LASTEXITCODE -ne 0) { throw 'Image tooling failed to install' }
if ($LogoFile) {
  & $python tools\install_smd_brand.py --file "$LogoFile"
} else {
  & $python tools\install_smd_brand.py --fetch
}
if ($LASTEXITCODE -ne 0) { throw 'Cannot verify/download SMD logo. Ask SMD for the original logo file and rerun with -LogoFile.' }
Write-Host 'Brand installed. Run start_desktop_windows.ps1 or build_windows_desktop.ps1.'
