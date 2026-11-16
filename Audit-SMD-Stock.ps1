# Read-only check: NEVER alters stock, weights, voucher history, or balances.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Write-Host 'SMD Jewellery ERP - Read-only stock reconciliation check' -ForegroundColor Cyan
if (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3 "$PSScriptRoot\inventory_audit.py"
} elseif (Get-Command python -ErrorAction SilentlyContinue) {
    & python "$PSScriptRoot\inventory_audit.py"
} else {
    throw 'Python 3 is required for the local stock audit.'
}
if ($LASTEXITCODE -ne 0) {
    throw 'The inventory audit reported an exception. Keep the original records unchanged and investigate the details.'
}
Write-Host 'Stock audit passed without changing a single record.' -ForegroundColor Green
