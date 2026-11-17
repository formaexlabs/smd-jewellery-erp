# Read-only operator audit: NEVER alters stock, weights, voucher history or balances.
# Resolve a verified Python runtime; reject the broken Windows 'py' launcher
# that can exit successfully without running a single line of Python.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location $PSScriptRoot
. (Join-Path $PSScriptRoot 'tools\windows_python.ps1')
$runtime = Resolve-SMDPython
$launcher = @($runtime.Args)
Write-Host 'SMD Jewellery ERP - Read-only stock reconciliation check' -ForegroundColor Cyan
Write-Host ('Verified Python: ' + $runtime.Name + ' (' + $runtime.Path + ')')
& $runtime.Path @launcher (Join-Path $PSScriptRoot 'inventory_audit.py')
if ($LASTEXITCODE -ne 0) {
    throw 'The inventory audit reported an exception. Keep the original records unchanged and investigate the details.'
}
Write-Host 'Stock audit passed without changing a single record.' -ForegroundColor Green
