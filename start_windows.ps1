# Local-only Windows launcher for SMD Jewellery ERP.
# Execute: powershell -ExecutionPolicy Bypass -File .\start_windows.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv\Scripts\python.exe')) {
    Write-Host 'Creating local Python environment...'
    python -m venv .venv
}
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
& $python -m pip install -r requirements.txt
if (-not (Test-Path 'smd_data.sqlite3')) {
    Write-Host 'First-run owner account setup.'
    $secret = Read-Host 'Choose a new unique owner password (at least 12 characters)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try { $env:SMD_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
Write-Host 'Open http://127.0.0.1:8000 - username: owner'
try { & $python -m uvicorn app:app --host 127.0.0.1 --port 8000 }
finally { Remove-Item Env:SMD_ADMIN_PASSWORD -ErrorAction SilentlyContinue }
