# Local demo only. No Docker, production database, cloud settings or external network binding.
param([switch] $Examples)
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $environment = Join-Path $PSScriptRoot 'private\preview-venv'
    $python = Join-Path $environment 'Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $python)) {
        if (Get-Command python3.14.exe -ErrorAction SilentlyContinue) {
            & python3.14.exe -m venv $environment
        } else {
            & py.exe -3.14 -m venv $environment
        }
        if ($LASTEXITCODE -ne 0) { throw 'Python 3.14 is required.' }
    }
    $requirements = Join-Path $PSScriptRoot 'backend\requirements.txt'
    $stamp = Join-Path $environment 'requirements.sha256'
    $hash = (Get-FileHash -LiteralPath $requirements).Hash
    if (-not (Test-Path -LiteralPath $stamp) -or (Get-Content -LiteralPath $stamp) -ne $hash) {
        & $python -m pip install --disable-pip-version-check -r $requirements
        if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
        Set-Content -LiteralPath $stamp -Value $hash -Encoding ascii
    }
    Push-Location -LiteralPath (Join-Path $PSScriptRoot 'frontend')
    try {
        if (-not (Test-Path -LiteralPath 'node_modules\.bin\vite.cmd') -or
            -not (Test-Path -LiteralPath 'node_modules\katex\package.json') -or
            -not (Test-Path -LiteralPath 'node_modules\@fontsource-variable\rubik\package.json') -or
            -not (Test-Path -LiteralPath 'node_modules\lucide-react\package.json')) {
            & npm.cmd ci --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
        }
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
    } finally {
        Pop-Location
    }
    if ($Examples) {
        Write-Host 'Sample analytics: http://localhost:8766/'
        & $python -m backend.preview --examples
    } else {
        & $python -m backend.preview
    }
    if ($LASTEXITCODE -ne 0) { throw 'Could not start the local preview.' }
} finally {
    Pop-Location
}
