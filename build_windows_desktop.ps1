# Build the SMD desktop locally on Windows. Do not use this for cross-compilation.
# Use an existing healthy project virtualenv, or create one from a VERIFIED
# Python interpreter. Some Windows 'py' launcher stubs exit 0 but create nothing.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location $PSScriptRoot

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    throw 'A Windows workstation is required to build the SMD desktop executable.'
}
if (-not (Test-Path 'static\branding\smd-logo.png' -PathType Leaf) -or
    -not (Test-Path 'static\branding\smd-icon.ico' -PathType Leaf)) {
    throw 'Approved SMD branding is missing; restore static\branding assets before building.'
}

$venv = Join-Path $PSScriptRoot '.venv'
$python = Join-Path $venv 'Scripts\python.exe'

function Test-SMDPythonVenv {
    param([string]$Interpreter)
    if (-not (Test-Path -LiteralPath $Interpreter -PathType Leaf)) { return $false }
    $probe = @(& $Interpreter -c "import sys, venv; print('SMD_VENV_OK' if sys.version_info >= (3, 10) and sys.prefix != sys.base_prefix else 'SMD_VENV_BAD')" 2>$null)
    if ($LASTEXITCODE -ne 0 -or -not ($probe -contains 'SMD_VENV_OK')) { return $false }
    $pip = @(& $Interpreter -m pip --version 2>$null)
    return ($LASTEXITCODE -eq 0 -and $pip.Count -gt 0)
}

if (-not (Test-SMDPythonVenv -Interpreter $python)) {
    # Prefer the confirmed working "python" command. "py" may be a launcher
    # that reports success even though it has no usable runtime.
    $candidates = @()
    foreach ($name in @('python', 'py', 'python3')) {
        $candidate = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($candidate) {
            $argsForPython = @()
            if ($name -eq 'py') { $argsForPython = @('-3') }
            $candidates += [PSCustomObject]@{
                Name = $name
                Path = $candidate.Source
                Args = $argsForPython
            }
        }
    }
    if (-not $candidates) {
        throw 'No Python command found. Install Python 3.10+ with pip and venv, and reopen PowerShell.'
    }

    $created = $false
    foreach ($candidate in $candidates) {
        $launcherArgs = @($candidate.Args)
        Write-Host ('Checking Python: ' + $candidate.Name + ' (' + $candidate.Path + ')') -ForegroundColor Cyan
        $baseProbe = @(& $candidate.Path @launcherArgs -c "import sys, venv; print('SMD_BASE_PYTHON_OK' if sys.version_info >= (3, 10) and sys.prefix == sys.base_prefix else 'SMD_BASE_PYTHON_BAD')" 2>$null)
        if ($LASTEXITCODE -ne 0 -or -not ($baseProbe -contains 'SMD_BASE_PYTHON_OK')) {
            Write-Warning ('Python candidate ' + $candidate.Name + ' failed the base-interpreter probe. It may be unavailable, a broken launcher, or the target .venv itself.')
            continue
        }
        Write-Host ('Creating SMD project virtualenv using ' + $candidate.Name + '...') -ForegroundColor Cyan
        # --clear replaces only the generated .venv directory under this repository;
        # never touch the user's system Python, local stock data or photo directories.
        & $candidate.Path @launcherArgs -m venv --clear $venv
        $venvExit = $LASTEXITCODE
        if ($venvExit -eq 0 -and (Test-SMDPythonVenv -Interpreter $python)) {
            $created = $true
            break
        }
        Write-Warning ('Python candidate ' + $candidate.Name +
            ' failed to create a usable virtualenv (exit code ' + $venvExit + ').')
    }
    if (-not $created) {
        throw 'Could not create .venv\Scripts\python.exe with pip. Check python --version, python -m venv --help, and Python installation; then retry.'
    }
}

Write-Host ('Using Python interpreter: ' + $python) -ForegroundColor Green
& $python -m pip install --disable-pip-version-check -r requirements-desktop.txt 'pyinstaller>=6,<7'
if ($LASTEXITCODE -ne 0) { throw 'Desktop dependency installation failed in .venv.' }

& $python -m PyInstaller --noconfirm --clean --onedir --windowed `
  --name SMD-Jewellery-ERP --icon 'static\branding\smd-icon.ico' `
  --add-data 'static:static' `
  --collect-all webview `
  --hidden-import uvicorn.loops.auto --hidden-import uvicorn.loops.asyncio `
  --hidden-import uvicorn.protocols.http.auto --hidden-import uvicorn.protocols.http.h11_impl `
  --hidden-import uvicorn.lifespan.on `
  desktop.py
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed. See PyInstaller output above.' }
$exe = Join-Path $PSScriptRoot 'dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe'
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw ('PyInstaller returned success but the expected Windows executable was not found: ' + $exe)
}
Write-Host ('Built executable: ' + $exe) -ForegroundColor Green
Write-Host 'Run the Windows release verifier and test login, photos, backups and physical devices before distribution.'
