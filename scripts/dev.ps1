$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$PythonExe = Join-Path $BackendDir ".venv\Scripts\python.exe"
$ConfigJsPath = Join-Path $FrontendDir "public\config.js"
$OriginalConfig = Get-Content -Path $ConfigJsPath -Raw -Encoding UTF8

if (-not (Test-Path $PythonExe)) {
    throw "Backend venv not found: $PythonExe"
}

$ApiConfig = @"
window.__APP_CONFIG__ = {
  appTitle: 'AutoFixFlow',
  apiBaseUrl: '/api/v1',
  dataSource: 'api',
  enableMockTrigger: true,
  enableMockRoleSwitch: true,
  gitWebBaseUrl: 'https://git.internal.local',
  jenkinsWebBaseUrl: 'https://jenkins.internal.local',
};
"@

$BackendProc = $null
try {
    Write-Host "[1/3] Switching frontend/public/config.js to dataSource: 'api' (restored on exit)..." -ForegroundColor Cyan
    [System.IO.File]::WriteAllText($ConfigJsPath, $ApiConfig, [System.Text.UTF8Encoding]::new($false))

    Write-Host "[2/3] Starting FastAPI backend on http://127.0.0.1:24800 ..." -ForegroundColor Cyan
    $env:ADAPTER_MODE = if ($env:ADAPTER_MODE) { $env:ADAPTER_MODE } else { "mock" }
    $env:DATABASE_URL = if ($env:DATABASE_URL) { $env:DATABASE_URL } else { "sqlite:///./autofixflow.db" }
    $BackendProc = Start-Process -FilePath $PythonExe `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "24800" `
        -WorkingDirectory $BackendDir `
        -PassThru `
        -NoNewWindow

    Start-Sleep -Seconds 2
    Write-Host "[3/3] Starting Vite frontend on http://localhost:24173 (Ctrl+C to stop both)..." -ForegroundColor Green
    Push-Location $FrontendDir
    try {
        npm run dev
    } finally {
        Pop-Location
    }
} finally {
    Write-Host "`nCleaning up..." -ForegroundColor Yellow
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    }
    [System.IO.File]::WriteAllText($ConfigJsPath, $OriginalConfig, [System.Text.UTF8Encoding]::new($false))
    Write-Host "Restored frontend/public/config.js and stopped backend." -ForegroundColor Yellow
}
