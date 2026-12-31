# Install all dependencies for the Device Health Prognostics Framework
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

Write-Host '[1/3] Checking Python dependencies...' -ForegroundColor Cyan
$anaconda = 'C:\ProgramData\anaconda3\python.exe'
$pythonCmd = if (Test-Path $anaconda) { $anaconda } else { 'python' }
& $pythonCmd -c "import psutil, numpy, pandas, sklearn, joblib; print('All Python packages available')"
if ($LASTEXITCODE -ne 0) {
    & $pythonCmd -m pip install -r (Join-Path $root 'python-service\requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
}

Write-Host '[2/3] Installing Express backend dependencies...' -ForegroundColor Cyan
Push-Location (Join-Path $root 'server')
npm install
if ($LASTEXITCODE -ne 0) { throw 'Server dependency installation failed.' }
Pop-Location

Write-Host '[3/3] Installing React frontend dependencies...' -ForegroundColor Cyan
Push-Location (Join-Path $root 'client')
npm install
if ($LASTEXITCODE -ne 0) { throw 'Client dependency installation failed.' }
Pop-Location

Write-Host 'Setup complete. Run .\start.ps1 to launch all services.' -ForegroundColor Green
