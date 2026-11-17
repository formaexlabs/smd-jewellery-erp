# Windows build + verification. GitHub publishing requires explicit -PublishGitHub.
# Requires Windows and Python. GitHub CLI login is only used with -PublishGitHub.
param([string]$Owner = 'formaexlabs', [switch]$PublishGitHub, [switch]$SkipGitHub, [switch]$SkipInteractiveTest, [switch]$BuildInstaller)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    throw 'This build must run on a Windows computer.'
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
if ($BuildInstaller) {
    Write-Host 'Optional step: Create an install-once Windows Setup.exe'
    & (Join-Path $PSScriptRoot 'build_windows_installer.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'The optional Windows installer build failed' }
}
if ($PublishGitHub -and -not $SkipGitHub) {
    Write-Host 'Step 4 / 4: Intentionally publish to the PRIVATE SMD GitHub repository'
    & (Join-Path $PSScriptRoot 'publish_to_github_windows.ps1') -Owner $Owner
    if ($LASTEXITCODE -ne 0) { throw 'Private GitHub publication failed' }
} else { Write-Host 'Step 4 / 4: GitHub publication skipped by default (add -PublishGitHub only if intentionally required)' }
Write-Host 'SMD Windows release preparation completed. For a normal installed app, run .\\build_windows_installer.ps1 (requires Inno Setup), then run Setup.exe once.'
Write-Host 'Device, licence and Windows installer acceptance are still required before distributing to customers.'
