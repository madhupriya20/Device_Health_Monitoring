# Launch all three services in separate windows
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$anaconda = 'C:\ProgramData\anaconda3\python.exe'
$pythonCmd = if (Test-Path $anaconda) { "`"$anaconda`"" } else { 'python' }

Start-Process powershell -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='Python Collector + ML :8001'; Set-Location '$root'; & $pythonCmd python-service/service.py"
Start-Sleep -Seconds 2

Start-Process powershell -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='Express API + SQLite :4000'; Set-Location '$root'; node server/index.js"
Start-Sleep -Seconds 2

Start-Process powershell -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='React Dashboard :5173'; Set-Location '$root\client'; npm run dev"

Write-Host 'Starting services:' -ForegroundColor Cyan
Write-Host '  Python collector + ML : http://127.0.0.1:8001'
Write-Host '  Express API           : http://localhost:4000/api'
Write-Host '  React dashboard       : http://localhost:5173'
Write-Host 'Demo login: demo / demo1234' -ForegroundColor Green
