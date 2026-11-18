# Run the SMD regression suite without touching real inventory data.
# Uses an isolated temporary Python virtualenv and a temporary SQLite/photo path.
# No GitHub Actions minutes and no Windows executable build required.
# Release builds use -RequireNode to require complete UI checks.
param([switch]$RequireNode)
$ErrorActionPreference = 'Stop'
# PowerShell 7+: do not turn native process exit codes into terminating errors
# during Python candidate probing. All required commands check $LASTEXITCODE.
$PSNativeCommandUseErrorActionPreference = $false
Set-Location $PSScriptRoot

# Run native process/probe tests on the packaging workstation (PowerShell 5.1).
# They use only disposable temp files and never access customer stock data.
Write-Host 'Checking real Windows Python probes and false-success launchers...' -ForegroundColor Cyan
& (Join-Path $PSScriptRoot 'tests\windows_python_probe.ps1')

# Locate a usable interpreter. The Windows 'py' launcher can exist even
# when there is no Python runtime installed. Do not select it just by its name.
$candidates = @()
foreach ($commandName in @('python', 'py', 'python3')) {
    $candidate = Get-Command $commandName -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($candidate) {
        $launcherArgs = @()
        if ($commandName -eq 'py') { $launcherArgs = @('-3') }
        $candidates += [PSCustomObject]@{
            Name = $commandName
            Path = $candidate.Source
            Args = $launcherArgs
        }
    }
}
if (-not $candidates) {
    throw 'Python was not found. Install Python 3.10+ from python.org, enable the Python launcher, then reopen PowerShell.'
}

$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('smd-review-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot -ErrorAction Stop | Out-Null

$names = @('SMD_DB_PATH', 'SMD_UPLOAD_DIR', 'SMD_DATABASE_URL',
           'SMD_PHOTO_STORE', 'SMD_ADMIN_PASSWORD')
$previous = @{}
foreach ($name in $names) {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

try {
    $venv = Join-Path $tempRoot 'venv'
    $python = Join-Path $venv 'Scripts\python.exe'
    $success = $false
    foreach ($candidate in $candidates) {
        Write-Host ("Checking Python candidate: " + $candidate.Name + " (" + $candidate.Path + ")") -ForegroundColor Cyan
        $argsForPython = @($candidate.Args)
        & $candidate.Path @argsForPython -c 'import sys, venv; print(sys.version); sys.exit(0 if sys.version_info >= (3, 10) else 2)'
        if ($LASTEXITCODE -ne 0) {
            Write-Warning ("Python candidate " + $candidate.Name + " is missing, too old, or cannot import venv.")
            continue
        }

        # A failed interpreter may leave a partially-created venv. It is safe
        # to clear only the disposable folder created by this script.
        if (Test-Path $venv) { Remove-Item -LiteralPath $venv -Recurse -Force }
        Write-Host ("Creating isolated environment using " + $candidate.Name + "...") -ForegroundColor Cyan
        & $candidate.Path @argsForPython -m venv $venv
        $venvStatus = $LASTEXITCODE
        if ($venvStatus -eq 0 -and (Test-Path $python -PathType Leaf)) {
            $success = $true
            break
        }
        Write-Warning ("Virtual environment creation failed for " + $candidate.Name +
            " (exit code " + $venvStatus + "). Check Python's venv/ensurepip installation.")
    }
    if (-not $success) {
        throw 'Could not create a temporary Python environment with any installed interpreter. Run py -0p, py -3 --version and python --version in a new PowerShell window; install or repair Python 3.10+ (including pip and venv), then retry.'
    }

    & $python -m pip install --disable-pip-version-check --quiet -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Installing test dependencies failed.' }

    # Force all tests into a separate, disposable data directory.
    [Environment]::SetEnvironmentVariable('SMD_DATABASE_URL', $null, 'Process')
    $env:SMD_PHOTO_STORE = 'local'
    $env:SMD_DB_PATH = Join-Path $tempRoot 'test-only.sqlite3'
    $env:SMD_UPLOAD_DIR = Join-Path $tempRoot 'photos'
    $env:SMD_ADMIN_PASSWORD = 'SMD-TEST-ONLY-' + [Guid]::NewGuid().ToString('N')

    Write-Host 'Running SMD Python compilation checks...' -ForegroundColor Cyan
    & $python -m compileall -q app.py inventory_audit.py recovery.py license_contract.py tests
    if ($LASTEXITCODE -ne 0) { throw 'Python compilation checks failed.' }

    Write-Host 'Checking repository entrypoints, static assets and retired publication paths...' -ForegroundColor Cyan
    & $python (Join-Path $PSScriptRoot 'tools\check_repository_hygiene.py')
    if ($LASTEXITCODE -ne 0) { throw 'Repository integrity audit failed; no Windows release may proceed.' }

    Write-Host 'Verifying the locked HTTP route contract before packaging...' -ForegroundColor Cyan
    & $python (Join-Path $PSScriptRoot 'tools\audit_api_routes.py')
    if ($LASTEXITCODE -ne 0) { throw 'HTTP method/path/status contract drift detected; review the API change before packaging.' }

    Write-Host 'Running all SMD regression tests with disposable test data...' -ForegroundColor Cyan
    & $python -m pytest -q --tb=short
    if ($LASTEXITCODE -ne 0) { throw 'Regression tests failed; do not merge this branch.' }

    $node = Get-Command node -ErrorAction SilentlyContinue
    if ($node) {
        Write-Host 'Checking all JavaScript modules and generated UI workflows...' -ForegroundColor Cyan
        foreach ($relative in @('static\app.js','static\hardware.js',
                               'static\operations_v09.js','static\operations_v10.js',
                               'license-admin\api\licenses.js','license-admin\src\main.js')) {
            $source = Join-Path $PSScriptRoot $relative
            if (-not (Test-Path $source -PathType Leaf)) {
                throw ('Required JavaScript source is missing: ' + $relative)
            }
            & $node.Source --check $source
            if ($LASTEXITCODE -ne 0) { throw ('JavaScript syntax check failed: ' + $relative) }
        }
        $contract = Join-Path $PSScriptRoot 'tests\v11_ux_contract.js'
        if (-not (Test-Path $contract -PathType Leaf)) {
            throw 'The generated desktop UI regression contract is missing.'
        }
        & $node.Source $contract
        if ($LASTEXITCODE -ne 0) { throw 'Generated desktop UI regression contract failed.' }
    } elseif ($RequireNode) {
        throw 'Node.js is required on the Windows packaging workstation to verify the desktop UI. No customer needs Node.js.'
    } else {
        Write-Warning 'Node.js is unavailable; JavaScript verification was skipped (not a release build).'
    }
    Write-Host 'PASS: SMD regression suite and required checks succeeded.' -ForegroundColor Green
    Write-Host 'Only disposable test records were used. Do not treat this as Windows hardware certification.'
}
finally {
    foreach ($name in $names) {
        [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
    }
    if (Test-Path $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
