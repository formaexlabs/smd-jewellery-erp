# Executable Windows PowerShell 5.1 regression checks for Python detection.
# Run from repository root: .\tests\windows_python_probe.ps1
# All environments and fake launchers are created under a disposable TEMP folder.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
. (Join-Path (Split-Path $PSScriptRoot) 'tools\windows_python.ps1')

$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('smd-probe-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot -ErrorAction Stop | Out-Null
try {
    # Real runtime: exercise exact native argument quoting in PowerShell 5.1.
    $base = Resolve-SMDPython
    if (-not $base.Path) { throw 'No verified base Python returned.' }
    $launcher = @($base.Args)
    $testVenv = Join-Path $tempRoot 'healthy-venv'
    & $base.Path @launcher -m venv $testVenv
    if ($LASTEXITCODE -ne 0) { throw 'Could not create disposable healthy venv.' }
    $venvPython = Join-Path $testVenv 'Scripts\python.exe'
    if (-not (Test-SMDVenv -PythonPath $venvPython)) {
        throw 'Working Python venv/pip was incorrectly rejected.'
    }
    if (Test-SMDVenv -PythonPath $base.Path) {
        throw 'Base interpreter was incorrectly accepted as a virtual environment.'
    }

    # A zero-exit executable without stdout is NOT proof that Python ran.
    $fake = Join-Path $tempRoot 'fake-python.cmd'
    Set-Content -LiteralPath $fake -Encoding Ascii -Value "@echo off`r`nexit /b 0`r`n"
    $script:fakePythonPath = $fake

    & {
        function Get-Command {
            param($Name, $CommandType, $ErrorAction)
            return [PSCustomObject]@{ Source = $script:fakePythonPath }
        }
        $rejected = $false
        try { Resolve-SMDPython | Out-Null }
        catch {
            if ($_.Exception.Message -like 'No working Python*') { $rejected = $true }
            else { throw }
        }
        if (-not $rejected) { throw 'Zero-exit/no-output fake launcher was accepted.' }
    }

    # A launcher that *prints* the sentinel but exits nonzero also fails.
    Set-Content -LiteralPath $fake -Encoding Ascii -Value "@echo off`r`necho SMD_PYTHON_OK`r`nexit /b 7`r`n"
    & {
        function Get-Command {
            param($Name, $CommandType, $ErrorAction)
            return [PSCustomObject]@{ Source = $script:fakePythonPath }
        }
        $rejected = $false
        try { Resolve-SMDPython | Out-Null }
        catch {
            if ($_.Exception.Message -like 'No working Python*') { $rejected = $true }
            else { throw }
        }
        if (-not $rejected) { throw 'Nonzero-exit fake launcher was accepted.' }
    }

    # A pretend python that echoes the venv sentinel but cannot run pip fails.
    Set-Content -LiteralPath $fake -Encoding Ascii -Value "@echo off`r`nif %1==-m exit /b 2`r`necho SMD_VENV_OK`r`nexit /b 0`r`n"
    if (Test-SMDVenv -PythonPath $fake) {
        throw 'Fake venv with no pip output was incorrectly accepted.'
    }
    Write-Host 'PASS: Python probe, real venv/pip and false-success launchers rejected.' -ForegroundColor Green
}
finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
