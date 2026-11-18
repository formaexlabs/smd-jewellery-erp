# Manual, local-only backup of the REAL desktop SQLite and photographs.
# Uses the verified Python launcher; never accepts a false-success 'py' stub.
# Backup archives are unencrypted and must be kept on a private external drive.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location $PSScriptRoot
. (Join-Path $PSScriptRoot 'tools\windows_python.ps1')
$runtime = Resolve-SMDPython
$launcher = @($runtime.Args)
Write-Host 'SMD Jewellery ERP - Private inventory backup' -ForegroundColor Cyan
Write-Host ('Verified Python: ' + $runtime.Name + ' (' + $runtime.Path + ')')
& $runtime.Path @launcher (Join-Path $PSScriptRoot 'backup.py')
if ($LASTEXITCODE -ne 0) { throw 'Backup failed. No new verified backup was produced.' }
Write-Host 'Backup completed. Keep the archive private and check a restore into a NEW disposable folder.' -ForegroundColor Green
Write-Host 'Use restore_backup.py --verify-only before attempting any recovery. Never overwrite the live stock database.'
