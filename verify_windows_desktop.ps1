# Windows-only acceptance smoke test for an already BUILT SMD desktop executable.
# Never creates or modifies production stock; uses only the app's existing login.
param([switch]$SkipLaunch)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    throw 'Windows is required for native SMD desktop verification.'
}
$exe = Join-Path $PSScriptRoot 'dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe'
if (-not (Test-Path $exe -PathType Leaf)) { throw "Windows executable not found: $exe" }
$branded = Join-Path $PSScriptRoot 'dist\SMD-Jewellery-ERP\_internal\static\branding\smd-logo.png'
if (-not (Test-Path $branded -PathType Leaf)) {
    throw 'Bundled SMD branding is missing from the Windows distribution.'
}
# Check the EXE actually has a Windows portable-executable header.
$fs = [System.IO.File]::OpenRead($exe)
try {
    if ($fs.ReadByte() -ne 77 -or $fs.ReadByte() -ne 90) {
        throw 'Not a valid Windows PE executable (missing MZ header).'
    }
} finally { $fs.Dispose() }
$hash = (Get-FileHash -Path $exe -Algorithm SHA256).Hash
Write-Host "Executable SHA256: $hash"
Write-Host 'Approved SMD branding asset: bundled and present.'
$signature = Get-AuthenticodeSignature -FilePath $exe
if ($signature.Status -ne 'Valid') {
    Write-Warning 'This build is not code-signed. Do not present it as a signed production release.'
}
if ($SkipLaunch) {
    Write-Warning 'Windows process launch and isolated local API health check SKIPPED. This is not a release acceptance pass.'
    exit 0
}

# A normal desktop launch uses %LOCALAPPDATA%\SMD Jewellery ERP. Never run
# an automated smoke test against that directory: it can contain real stock.
# Point the child executable at a fresh, disposable LOCALAPPDATA instead.
$smokeRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('smd-release-smoke-' + [Guid]::NewGuid().ToString('N'))
$expectedDb = Join-Path $smokeRoot 'SMD Jewellery ERP\smd.sqlite3'
$expectedPhotos = Join-Path $smokeRoot 'SMD Jewellery ERP\photos'
$originalLocalAppData = [Environment]::GetEnvironmentVariable('LOCALAPPDATA', 'Process')
if ($originalLocalAppData) {
    $liveDb = Join-Path $originalLocalAppData 'SMD Jewellery ERP\smd.sqlite3'
    $liveDbFullPath = [System.IO.Path]::GetFullPath($liveDb)
    $testDbFullPath = [System.IO.Path]::GetFullPath($expectedDb)
    if ($testDbFullPath -ieq $liveDbFullPath) {
        throw 'Smoke-test data path collides with the real inventory directory.'
    }
}
New-Item -ItemType Directory -Path $smokeRoot -ErrorAction Stop | Out-Null
$envNames = @('LOCALAPPDATA', 'SMD_ADMIN_PASSWORD', 'SMD_DATABASE_URL',
              'SMD_DB_PATH', 'SMD_UPLOAD_DIR', 'SMD_PHOTO_STORE')
$previousEnv = @{}
foreach ($key in $envNames) {
    $previousEnv[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
}
$process = $null
$healthy = $false
$cleanupProblem = $null
try {
    try {
        # Start-Process inherits the temporary environment. Restore the
        # PowerShell session environment immediately after process creation.
        [Environment]::SetEnvironmentVariable('LOCALAPPDATA', $smokeRoot, 'Process')
        [Environment]::SetEnvironmentVariable('SMD_ADMIN_PASSWORD',
            ('SMD-SMOKE-TEST-ONLY-' + [Guid]::NewGuid().ToString('N')), 'Process')
        [Environment]::SetEnvironmentVariable('SMD_DATABASE_URL', $null, 'Process')
        [Environment]::SetEnvironmentVariable('SMD_DB_PATH', $expectedDb, 'Process')
        [Environment]::SetEnvironmentVariable('SMD_UPLOAD_DIR', $expectedPhotos, 'Process')
        [Environment]::SetEnvironmentVariable('SMD_PHOTO_STORE', 'local', 'Process')
        Write-Host 'Launching the packaged desktop with a disposable LOCALAPPDATA and first-run test account.'
        $process = Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe) -PassThru -ErrorAction Stop
    }
    finally {
        foreach ($key in $envNames) {
            [Environment]::SetEnvironmentVariable($key, $previousEnv[$key], 'Process')
        }
    }
    if (-not $process) { throw 'The packaged SMD executable did not start.' }
    if (-not (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) {
        throw 'Get-NetTCPConnection is required to verify the packaged local API on Windows.'
    }
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        $process.Refresh()
        if ($process.HasExited) {
            throw ('The packaged SMD executable exited early (code ' + $process.ExitCode + ').')
        }
        $sockets = @(Get-NetTCPConnection -OwningProcess $process.Id -State Listen -ErrorAction SilentlyContinue |
            Where-Object { $_.LocalAddress -eq '127.0.0.1' })
        foreach ($socket in $sockets) {
            try {
                $health = Invoke-RestMethod -Uri "http://127.0.0.1:$($socket.LocalPort)/api/health" -TimeoutSec 2
                if ($health.status -eq 'ok') { $healthy = $true; break }
            }
            catch { }
        }
        if ($healthy) { break }
    }
    if (-not $healthy) {
        throw 'Isolated packaged desktop did not answer /api/health. Check WebView2 and first-run initialization.'
    }
    if (-not (Test-Path -LiteralPath $expectedDb -PathType Leaf)) {
        throw 'Desktop ignored the disposable data directory; no production-safe smoke verification is possible.'
    }
}
finally {
    # Stop only the EXE started by this test. Never terminate an existing
    # operator desktop session or delete the user's real data directory.
    if ($process) {
        try {
            $process.Refresh()
            if (-not $process.HasExited) {
                Stop-Process -Id $process.Id -Force -ErrorAction Stop
                if (-not $process.WaitForExit(15000)) {
                    throw 'Test desktop process did not stop after its smoke test.'
                }
            }
        }
        catch {
            $cleanupProblem = $_.Exception.Message
        }
        finally { $process.Dispose() }
    }
    # All cleanup is limited to the unique folder created above.
    for ($attempt = 0; $attempt -lt 10; $attempt++) {
        try {
            if (Test-Path -LiteralPath $smokeRoot) {
                Remove-Item -LiteralPath $smokeRoot -Recurse -Force -ErrorAction Stop
            }
        }
        catch {
            if ($attempt -eq 9) { $cleanupProblem = $_.Exception.Message }
        }
        if (-not (Test-Path -LiteralPath $smokeRoot)) { break }
        Start-Sleep -Milliseconds 500
    }
    if (Test-Path -LiteralPath $smokeRoot) {
        throw ('Disposable desktop profile could not be cleaned: ' + $smokeRoot + '. ' + $cleanupProblem)
    }
    if ($cleanupProblem) { throw ('Disposable desktop cleanup failed: ' + $cleanupProblem) }
}
Write-Host 'PASS: Packaged desktop answered loopback health using isolated test-only SQLite and photos.' -ForegroundColor Green
Write-Host 'The test process was stopped and its disposable user data was removed. No production stock directory was opened.'
Write-Host 'Manual acceptance remains: installer upgrade/uninstall, devices, recovery drill and licence authorization.'
