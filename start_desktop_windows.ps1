# Development-only launcher for the native SMD Windows desktop window.
# Production users open the installed EXE from Start; they do not run PowerShell.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location $PSScriptRoot
. (Join-Path $PSScriptRoot 'tools\windows_python.ps1')
$venv = Join-Path $PSScriptRoot '.venv'
$python = Join-Path $venv 'Scripts\python.exe'
if (-not (Test-SMDVenv -PythonPath $python)) {
    $runtime = Resolve-SMDPython
    $launcher = @($runtime.Args)
    Write-Host ('Creating isolated SMD environment with ' + $runtime.Name) -ForegroundColor Cyan
    & $runtime.Path @launcher -m venv --clear $venv
    if ($LASTEXITCODE -ne 0 -or -not (Test-SMDVenv -PythonPath $python)) {
        throw 'Could not create a valid .venv\Scripts\python.exe with pip. Repair Python then retry.'
    }
}
& $python -m pip install --disable-pip-version-check -r requirements-desktop.txt
if ($LASTEXITCODE -ne 0) { throw 'Python desktop dependencies failed to install.' }
& $python desktop.py
if ($LASTEXITCODE -ne 0) { throw 'The SMD desktop program could not start.' }
