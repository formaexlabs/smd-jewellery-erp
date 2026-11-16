# Run PowerShell in this extracted folder; double-click from Explorer also works.
# A native Windows app window opens. No online account, web hosting or subscription.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv\Scripts\python.exe')) { py -3 -m venv .venv }
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
& $python -m pip install -r requirements-desktop.txt
if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed' }
& $python desktop.py
if ($LASTEXITCODE -ne 0) { throw 'The SMD desktop program could not start' }
