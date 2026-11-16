# Owner-run publication helper. Does not expose GitHub tokens or change Bankverto.
# Run in PowerShell from the extracted SMD project directory.
param([string]$Owner = 'formaexlabs')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw 'Git is required. Install Git for Windows first.'
}
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    throw 'GitHub CLI (gh) is required to create the private repository. Install it from https://cli.github.com/'
}
& gh auth status 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Sign in to GitHub in the secure GitHub CLI flow.'
    & gh auth login
    if ($LASTEXITCODE -ne 0) { throw 'GitHub authentication was not completed.' }
}
if (-not (Test-Path .git)) { & git init -b main }
& git add .
& git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
    & git commit -m 'Build SMD Jewellery ERP v0.6 inventory import and classification'
    if ($LASTEXITCODE -ne 0) { throw 'Git commit failed. Check Git user.name and user.email configuration.' }
}
$repo = "$Owner/smd-jewellery-erp"
& gh repo view $repo --json name 2>$null
if ($LASTEXITCODE -eq 0) {
    Write-Host "Existing repository found: $repo"
    $remote = & git remote get-url origin 2>$null
    if ($LASTEXITCODE -ne 0) { & git remote add origin "https://github.com/$repo.git" }
    & git branch -M main
    & git push -u origin main
} else {
    Write-Host "Creating PRIVATE repository $repo"
    & gh repo create $repo --private --source . --remote origin --push
}
if ($LASTEXITCODE -ne 0) { throw 'GitHub publication failed; no Bankverto repository was modified.' }
Write-Host "Published: https://github.com/$repo"
