# Run the SMD regression suite without touching real inventory data.
# Uses an isolated temporary Python virtualenv and a temporary SQLite/photo path.
# No GitHub Actions minutes and no Windows executable build required.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$pythonLauncher = Get-Command py -ErrorAction SilentlyContinue
if (-not $pythonLauncher) {
    $pythonLauncher = Get-Command python -ErrorAction SilentlyContinue
}
if (-not $pythonLauncher) {
    throw 'Python 3.10+ is required. Install Python for Windows first.'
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
    if ($pythonLauncher.Name -eq 'py.exe' -or $pythonLauncher.Name -eq 'py') {
        & $pythonLauncher.Source -3 -m venv $venv
    } else {
        & $pythonLauncher.Source -m venv $venv
    }
    if ($LASTEXITCODE -ne 0) { throw 'Could not create temporary test environment.' }

    $python = Join-Path $venv 'Scripts\python.exe'
    if (-not (Test-Path $python -PathType Leaf)) {
        throw 'Temporary Python environment is incomplete.'
    }

    & $python -m pip install --disable-pip-version-check -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Installing test dependencies failed.' }

    # Force all tests into a separate, disposable data directory.
    [Environment]::SetEnvironmentVariable('SMD_DATABASE_URL', $null, 'Process')
    $env:SMD_PHOTO_STORE = 'local'
    $env:SMD_DB_PATH = Join-Path $tempRoot 'test-only.sqlite3'
    $env:SMD_UPLOAD_DIR = Join-Path $tempRoot 'photos'
    $env:SMD_ADMIN_PASSWORD = 'SMD-TEST-ONLY-' + [Guid]::NewGuid().ToString('N')

    Write-Host 'Running SMD Python compilation checks...' -ForegroundColor Cyan
    & $python -m compileall -q app.py inventory_audit.py recovery.py tests
    if ($LASTEXITCODE -ne 0) { throw 'Python compilation checks failed.' }

    Write-Host 'Running all SMD regression tests with disposable test data...' -ForegroundColor Cyan
    & $python -m pytest -q
    if ($LASTEXITCODE -ne 0) { throw 'Regression tests failed; do not merge this branch.' }

    $node = Get-Command node -ErrorAction SilentlyContinue
    if ($node) {
        Write-Host 'Checking JavaScript syntax...' -ForegroundColor Cyan
        & $node.Source --check (Join-Path $PSScriptRoot 'static\app.js')
        if ($LASTEXITCODE -ne 0) { throw 'JavaScript syntax check failed.' }
    } else {
        Write-Warning 'Node.js is unavailable; JavaScript syntax check was skipped.'
    }
    Write-Host 'PASS: SMD regression suite and available syntax checks succeeded.' -ForegroundColor Green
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
