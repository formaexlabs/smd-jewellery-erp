# Run with Windows PowerShell from the EXTRACTED SMD ERP source folder.
# This only reads the desktop's live SQLite and photographs; no cloud upload.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Write-Host "SMD Jewellery ERP - Private inventory backup" -ForegroundColor Cyan
Write-Host "Checking the desktop data folder and verifying the backup..."
if (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3 "$PSScriptRoot\backup.py"
} elseif (Get-Command python -ErrorAction SilentlyContinue) {
    & python "$PSScriptRoot\backup.py"
} else {
    throw 'Python 3 is required. Install Python before running this backup tool.'
}
if ($LASTEXITCODE -ne 0) { throw 'Backup failed. No new verified backup was produced.' }
Write-Host "Backup succeeded. Keep the archive private and copy it to a secure external drive." -ForegroundColor Green
Write-Host "For your first restore drill, use restore_backup.py with --verify-only, then restore to a NEW folder."
