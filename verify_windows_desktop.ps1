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
if ($SkipLaunch) { Write-Host 'Binary/static-file checks passed; interactive launch skipped.'; exit 0 }

Write-Host 'Starting SMD desktop window. If it is the first run, set the owner password in the local dialog.'
$process = Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe) -PassThru
$healthy = $false
$deadline = (Get-Date).AddSeconds(90)
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    $process.Refresh()
    if ($process.HasExited) { throw "SMD desktop executable exited early (code $($process.ExitCode))." }
    if (-not (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { break }
    $sockets = @(Get-NetTCPConnection -OwningProcess $process.Id -State Listen -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalAddress -eq '127.0.0.1' })
    foreach ($socket in $sockets) {
        try {
            $health = Invoke-RestMethod -Uri "http://127.0.0.1:$($socket.LocalPort)/api/health" -TimeoutSec 2
            if ($health.status -eq 'ok') { $healthy = $true; break }
        } catch { }
    }
    if ($healthy) { break }
}
if (-not $healthy) {
    Write-Warning 'The process remained open but local API health was not verified. Check first-run setup and WebView2.'
    exit 2
}
Write-Host 'Windows process started; the local SMD application service answered the health check.'
Write-Host 'Manual acceptance still required: login, inventory photo, label printing, and scan-to-return on real hardware.'
