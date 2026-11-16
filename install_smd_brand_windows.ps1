# Optional override: use a newly approved SMD logo file.
# v1.3 already contains the confirmed artwork, so no download is necessary.
param([string]$LogoFile = '')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not $LogoFile) {
  if ((Test-Path 'static\branding\smd-logo.png') -and (Test-Path 'static\branding\smd-icon.ico')) {
    Write-Host 'Approved SMD logo is already bundled. Nothing to download or install.'
    exit 0
  }
  throw 'Brand assets are missing. Supply -LogoFile with a company-approved image.'
}
if (-not (Test-Path '.venv\Scripts\python.exe')) { py -3 -m venv .venv }
$python=Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
& $python -m pip install 'Pillow>=11,<13'
if ($LASTEXITCODE -ne 0) { throw 'Image tooling failed to install' }
& $python tools\install_smd_brand.py --file "$LogoFile"
if ($LASTEXITCODE -ne 0) { throw 'Logo installation failed. Please check the approved image.' }
Write-Host 'Brand assets replaced. Rebuild the Windows executable to update its icon.'
