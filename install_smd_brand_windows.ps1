# Optional brand replacement by an authorised operator; current approved SMD
# logo/icon are already bundled. This changes source artwork, not live stock.
param([string]$LogoFile = '')
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location $PSScriptRoot
if (-not $LogoFile) {
    if ((Test-Path 'static\branding\smd-logo.png') -and (Test-Path 'static\branding\smd-icon.ico')) {
        Write-Host 'Approved SMD logo is already bundled; no download or replacement needed.'
        exit 0
    }
    throw 'Approved logo assets are missing. Supply -LogoFile with an authorised company image.'
}
if (-not (Test-Path -LiteralPath $LogoFile -PathType Leaf)) {
    throw 'The approved logo file was not found. Nothing was changed.'
}
. (Join-Path $PSScriptRoot 'tools\windows_python.ps1')
$venv = Join-Path $PSScriptRoot '.venv'
$python = Join-Path $venv 'Scripts\python.exe'
if (-not (Test-SMDVenv -PythonPath $python)) {
    $runtime = Resolve-SMDPython
    $launcher = @($runtime.Args)
    & $runtime.Path @launcher -m venv --clear $venv
    if ($LASTEXITCODE -ne 0 -or -not (Test-SMDVenv -PythonPath $python)) {
        throw 'Could not create a verified local Python environment. No brand assets were replaced.'
    }
}
& $python -m pip install --disable-pip-version-check 'Pillow>=11,<13'
if ($LASTEXITCODE -ne 0) { throw 'Image tooling failed to install; brand assets were not replaced.' }
& $python tools\install_smd_brand.py --file "$LogoFile"
if ($LASTEXITCODE -ne 0) { throw 'Brand installation failed. Verify the approved file before retrying.' }
Write-Host 'Approved source artwork replaced. Rebuild and verify the Windows executable and installer.'
