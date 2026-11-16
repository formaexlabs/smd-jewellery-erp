# One-command Windows build + verification + PRIVATE GitHub creation and push.
# Requires Windows, Python and an interactive GitHub CLI authorization.
param([string]$Owner = 'formaexlabs', [switch]$SkipGitHub, [switch]$SkipInteractiveTest)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    throw 'This build must run on a Windows computer.'
}
Write-Host 'Step 1 / 3: Build a branded Windows executable'
& (Join-Path $PSScriptRoot 'build_windows_desktop.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed' }
Write-Host 'Step 2 / 3: Verify the packaged executable and branding'
& (Join-Path $PSScriptRoot 'verify_windows_desktop.ps1') -SkipLaunch:$SkipInteractiveTest
if ($LASTEXITCODE -ne 0) { throw 'Windows verification did not pass' }
if (-not $SkipGitHub) {
    Write-Host 'Step 3 / 3: Create PRIVATE SMD GitHub repository and push the code'
    & (Join-Path $PSScriptRoot 'publish_to_github_windows.ps1') -Owner $Owner
    if ($LASTEXITCODE -ne 0) { throw 'Private GitHub publication failed' }
} else { Write-Host 'Step 3 / 3: GitHub publication explicitly skipped' }
Write-Host 'SMD Windows release preparation completed. Complete the on-device operator acceptance checklist.'
