# Windows workstation verification for SMD Jewellery ERP on main or reviewed branches.
# Runs source/unit tests and an operator React build. Never deploys Supabase.
# Optional -RequireDatabase runs all integration suites against the disposable
# local PostgreSQL database named EXACTLY smd_erp_test.
# Optional -BuildInstaller creates a local unsigned developer EXE; no publish.
[CmdletBinding()]
param(
    [switch]$RequireDatabase,
    [switch]$BuildInstaller
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
# Fail BEFORE running npm builds or Windows packaging if the mandatory
# real-database acceptance gate has not been requested.
if ($BuildInstaller -and -not $RequireDatabase) {
    throw "Building an SMD installer requires -RequireDatabase and zero-skipped PostgreSQL acceptance."
}
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $repo
if (-not (Test-Path (Join-Path $repo 'package.json'))) {
    throw "SMD repository root could not be found."
}
if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) {
    throw "Node.js >= 22.12.0 is required."
}
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw "npm.cmd is required."
}
$nodeVersionText = ((& node.exe --version) -replace '^v', '').Trim()
if ($LASTEXITCODE -ne 0) { throw "Could not check Node.js version." }
try { $nodeVersion = [version]$nodeVersionText } catch {
    throw "Unsupported Node.js version: $nodeVersionText"
}
if ($nodeVersion -lt [version]'22.12.0') {
    throw "Node.js >= 22.12.0 is required; detected $nodeVersionText"
}
if (-not (Test-Path (Join-Path $repo 'node_modules'))) {
    throw "Dependencies are missing. Run npm.cmd install --no-audit --no-fund from the repository root."
}
# The rebuild is now on main. A branch-name gate blocks production-hardening
# work after a squash merge and fails on detached CI checkouts. Verify the
# required desktop structure instead, rejecting old Python/WebView prototypes.
$requiredFoundation = @(
    'apps/api/db/010_isolated_jangad_custody.sql',
    'apps/api/src/server.mjs',
    'apps/operator/src/main.jsx',
    'apps/desktop/src/main.mjs',
    'docs/RELEASE_GATES.md'
)
foreach ($relative in $requiredFoundation) {
    if (-not (Test-Path (Join-Path $repo $relative))) {
        throw "Not the SMD Windows desktop rebuild: missing $relative."
    }
}
$packageInfo = Get-Content -Raw (Join-Path $repo 'package.json') | ConvertFrom-Json
if ($packageInfo.name -ne 'smd-jewellery-erp' -or
    -not ($packageInfo.workspaces -contains 'apps/api') -or
    -not ($packageInfo.workspaces -contains 'apps/operator') -or
    -not ($packageInfo.workspaces -contains 'apps/desktop')) {
    throw "Not the approved SMD desktop workspace layout."
}

$db = [Environment]::GetEnvironmentVariable('SMD_TEST_DATABASE_URL', 'Process')
if ($RequireDatabase -and [string]::IsNullOrWhiteSpace($db)) {
    throw "Set SMD_TEST_DATABASE_URL to your disposable local PostgreSQL smd_erp_test database first."
}
if (-not [string]::IsNullOrWhiteSpace($db)) {
    $parsed = $null
    if (-not [uri]::TryCreate($db, [UriKind]::Absolute, [ref]$parsed)) {
        throw "SMD_TEST_DATABASE_URL is not a valid absolute PostgreSQL URL."
    }
    if ($parsed.Scheme -notin @('postgres','postgresql') -or
        $parsed.AbsolutePath -ne '/smd_erp_test' -or
        $parsed.Host -notin @('localhost','127.0.0.1','[::1]','::1')) {
        throw "Integration tests only permit a loopback PostgreSQL URL with database /smd_erp_test."
    }
    # node-postgres connectionString query options can override the apparent
    # authority host/database (for example ?host=remote.example). Reject ALL
    # query options, even encoded or differently-cased keys, before running
    # any write-capable integration suite.
    if (-not [string]::IsNullOrEmpty($parsed.Query) -or
        -not [string]::IsNullOrEmpty($parsed.Fragment)) {
        throw "Integration database URL must not contain query options or fragments; use a plain local smd_erp_test URL."
    }
    Write-Host "Local disposable PostgreSQL integration tests enabled (credentials not displayed)."
} else {
    Write-Warning "No SMD_TEST_DATABASE_URL. Database integration tests may SKIP; a PASS is NOT production readiness."
}

function Run-Npm([string]$task) {
    Write-Host "Running SMD verification task: $task"
    & npm.cmd run $task
    if ($LASTEXITCODE -ne 0) { throw "SMD $task failed; stop before installer or deployment." }
}
Run-Npm 'test'
if ($RequireDatabase) {
    # npm test alone can exit 0 even with skipped integration suites.
    # This additional gate requires every pinned PostgreSQL integration
    # suite to finish successfully with exactly ZERO skipped tests.
    Run-Npm 'test:postgres:acceptance'
}
Run-Npm 'test:desktop'
Run-Npm 'test:operator'
Run-Npm 'test:staging:guards' # Mock-based; never logs into Supabase.
Run-Npm 'build'
if ($BuildInstaller) {
    Run-Npm 'desktop:win'
    Write-Host "Unsigned developer installer built locally; still requires Windows install/uninstall, backup/restore and two-device tests."
}
Write-Host "Source-level SMD verification completed. This is NOT Supabase RLS, two-device or production acceptance."
