# Local Windows regression, executable build, and optional installer only.
# NEVER creates GitHub repositories, commits, stages or pushes source code.
param([switch]$SkipInteractiveTest, [switch]$BuildInstaller)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    throw 'This build must run on a Windows computer.'
}
if ($BuildInstaller -and $SkipInteractiveTest) {
    throw 'Cannot build the installer with the packaged-app launch/health check skipped.'
}
Write-Host 'Step 1 / 4: Run disposable regression tests before building'
& (Join-Path $PSScriptRoot 'Verify-SMD-Review.ps1') -RequireNode
if ($LASTEXITCODE -ne 0) { throw 'Regression verification failed' }
Write-Host 'Step 2 / 4: Build a branded Windows executable'
& (Join-Path $PSScriptRoot 'build_windows_desktop.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed' }
Write-Host 'Step 3 / 4: Verify the packaged executable and branding'
& (Join-Path $PSScriptRoot 'verify_windows_desktop.ps1') -SkipLaunch:$SkipInteractiveTest
if ($LASTEXITCODE -ne 0) { throw 'Windows verification did not pass' }
if ($SkipInteractiveTest) {
    Write-Warning 'Packaged desktop startup and isolated health verification were skipped; this build is NOT release accepted.'
}
if ($BuildInstaller) {
    Write-Host 'Optional step: Create an install-once Windows Setup.exe'
    & (Join-Path $PSScriptRoot 'build_windows_installer.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'The optional Windows installer build failed' }
}
Write-Host 'Step 4 / 4: Release verification complete; GitHub source is never published by this script.'
Write-Host 'SMD Windows release preparation completed. For a normal installed app, run .\\build_windows_installer.ps1 (requires Inno Setup), then run Setup.exe once.'
Write-Host 'Device, licence and Windows installer acceptance are still required before distributing to customers.'
