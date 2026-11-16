# Publishes ONLY SMD Jewellery ERP to its own PRIVATE GitHub repository.
# Run on Windows after signing in via GitHub CLI; never touches Bankverto.
param([string]$Owner = 'formaexlabs')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if ($Owner -notmatch '^[A-Za-z0-9-]+$') { throw 'Invalid GitHub owner.' }
foreach ($tool in @('git', 'gh')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool is required. Install Git for Windows and GitHub CLI (https://cli.github.com/) first."
    }
}
& gh auth status 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Please complete GitHub sign-in using the official browser authorization flow.'
    & gh auth login
    if ($LASTEXITCODE -ne 0) { throw 'GitHub authentication was not completed.' }
}

$repo = "$Owner/smd-jewellery-erp"
$remoteUrl = "https://github.com/$repo.git"
if (-not (Test-Path '.git')) { & git init -b main }
if ($LASTEXITCODE -ne 0) { throw 'Could not initialize Git repository.' }

# Refuse to publish local databases, backups, photos, generated executables, or secrets.
$tracked = @(& git ls-files --cached --others --exclude-standard)
foreach ($path in $tracked) {
    if ($path -match '(?i)(^|/)(\.env$|\.env\.(?!.*\.example$)|photos/|uploads/|backups/|client-data/|dist/|build/|release-output/|\.venv/)' -or
        $path -match '(?i)\.(sqlite3?|db|exe|msix|msi|pfx|p12|pem|key|bak)$') {
        throw "Refusing GitHub push: possible private/generated file is tracked: $path"
    }
}

& git add -A
if ($LASTEXITCODE -ne 0) { throw 'Could not stage project source.' }
& git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
    & git commit -m 'Prepare SMD Jewellery ERP desktop release and Windows verification'
    if ($LASTEXITCODE -ne 0) { throw 'Commit failed. Set Git user.name and user.email, then retry.' }
}
& git branch -M main
if ($LASTEXITCODE -ne 0) { throw 'Could not select main branch.' }

& gh repo view $repo --json visibility --jq '.visibility' 2>$null
$visibility = if ($LASTEXITCODE -eq 0) { (& gh repo view $repo --json visibility --jq '.visibility').Trim() } else { $null }
if ($visibility) {
    if ($visibility -notin @('PRIVATE','private')) {
        throw "Existing repository $repo is not private. Refusing to publish."
    }
    Write-Host "Verified private GitHub repository: $repo"
} else {
    Write-Host "Creating private repository: $repo"
    & gh repo create $repo --private --description 'SMD Jewellery ERP - private desktop source'
    if ($LASTEXITCODE -ne 0) { throw 'GitHub repository creation failed. No unrelated repositories were changed.' }
}

# Older development bundles may be configured as origin; replace only THIS local remote.
& git remote get-url origin 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { & git remote set-url origin $remoteUrl }
else { & git remote add origin $remoteUrl }
if ($LASTEXITCODE -ne 0) { throw 'Could not configure the SMD GitHub remote.' }
& git push -u origin main
if ($LASTEXITCODE -ne 0) {
    throw 'GitHub push failed. No force push was attempted; inspect the remote before retrying.'
}
Write-Host "Published SMD source to PRIVATE repository: https://github.com/$repo"
