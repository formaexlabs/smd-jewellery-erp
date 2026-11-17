# Internal Windows helper. Dot-source this from supported root-level commands.
# Check actual stdout plus exit code; some Windows 'py' launcher stubs incorrectly
# exit 0 without executing Python. Only use a BASE interpreter for venv creation:
# recreating the target venv with its own running python.exe can corrupt it.
function Resolve-SMDPython {
    foreach ($name in @('python', 'py', 'python3')) {
        $command = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if (-not $command) { continue }
        $launcherArgs = @()
        if ($name -eq 'py') { $launcherArgs = @('-3') }
        try {
            $marker = @(& $command.Source @launcherArgs -c "import sys; print('SMD_PYTHON_OK' if sys.version_info >= (3, 10) and sys.prefix == sys.base_prefix else 'SMD_PYTHON_INVALID')" 2>$null)
            $code = $LASTEXITCODE
        } catch {
            continue
        }
        if ($code -eq 0 -and ($marker -contains 'SMD_PYTHON_OK')) {
            return [PSCustomObject]@{ Path = $command.Source; Args = $launcherArgs; Name = $name }
        }
    }
    throw 'No working Python 3.10+ interpreter found. Install or repair Python and reopen PowerShell. A command returning exit code 0 without executing Python is not accepted.'
}

function Test-SMDVenv {
    param([Parameter(Mandatory=$true)][string]$PythonPath)
    if (-not (Test-Path -LiteralPath $PythonPath -PathType Leaf)) { return $false }
    try {
        $marker = @(& $PythonPath -c "import sys; print('SMD_VENV_OK' if sys.version_info >= (3, 10) and sys.prefix != sys.base_prefix else 'SMD_VENV_BAD')" 2>$null)
        if ($LASTEXITCODE -ne 0 -or -not ($marker -contains 'SMD_VENV_OK')) { return $false }
        $pip = @(& $PythonPath -m pip --version 2>$null)
        return ($LASTEXITCODE -eq 0 -and $pip.Count -gt 0)
    } catch {
        return $false
    }
}
