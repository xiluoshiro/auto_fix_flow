$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$BundleDir = Join-Path $RootDir "offline_bundle"
$TarPath = Join-Path $BundleDir "autofixflow-images.tar"

Write-Host "[1/5] Preparing offline bundle directory: $BundleDir" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $BundleDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $BundleDir "frontend") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $BundleDir "scripts\intranet_glue") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $BundleDir "docs") | Out-Null

# Enforce legacy builder (Docker 18 compatibility check)
$env:DOCKER_BUILDKIT = "0"
$env:COMPOSE_DOCKER_CLI_BUILD = "0"

Write-Host "[2/5] Building autofixflow-frontend, backend, and worker images (BuildKit disabled)..." -ForegroundColor Cyan
docker build -t autofixflow-frontend:latest (Join-Path $RootDir "frontend")
if ($LASTEXITCODE -ne 0) { throw "Failed to build autofixflow-frontend" }

docker build -t autofixflow-backend:latest (Join-Path $RootDir "backend")
if ($LASTEXITCODE -ne 0) { throw "Failed to build autofixflow-backend" }

docker build -t autofixflow-worker:latest (Join-Path $RootDir "worker")
if ($LASTEXITCODE -ne 0) { throw "Failed to build autofixflow-worker" }

Write-Host "[3/5] Pulling base service images (postgres:15-bullseye, valkey/valkey:7.2)..." -ForegroundColor Cyan
docker pull postgres:15-bullseye
if ($LASTEXITCODE -ne 0) { throw "Failed to pull postgres:15-bullseye" }

docker pull valkey/valkey:7.2
if ($LASTEXITCODE -ne 0) { throw "Failed to pull valkey/valkey:7.2" }

Write-Host "[4/5] Exporting all images via docker save -> $TarPath ..." -ForegroundColor Cyan
docker save -o $TarPath `
    autofixflow-frontend:latest `
    autofixflow-backend:latest `
    autofixflow-worker:latest `
    postgres:15-bullseye `
    valkey/valkey:7.2
if ($LASTEXITCODE -ne 0) { throw "docker save failed" }

Write-Host "[5/5] Copying Compose v1 templates, glue scripts, and SHA256SUMS.txt..." -ForegroundColor Cyan
Copy-Item -Force (Join-Path $RootDir "docker-compose.prod.yml") $BundleDir
Copy-Item -Force (Join-Path $RootDir "docker-compose.runner.yml") $BundleDir
Copy-Item -Force (Join-Path $RootDir ".env.prod.example") $BundleDir
Copy-Item -Force (Join-Path $RootDir ".env.runner.example") $BundleDir
Copy-Item -Force (Join-Path $RootDir "frontend\config.prod.js") (Join-Path $BundleDir "frontend\config.prod.js")
Copy-Item -Force (Join-Path $RootDir "scripts\import_offline_bundle.sh") (Join-Path $BundleDir "import_offline_bundle.sh")
Copy-Item -Force (Join-Path $RootDir "scripts\intranet_glue\*") (Join-Path $BundleDir "scripts\intranet_glue\")
Copy-Item -Force (Join-Path $RootDir "docs\INTRANET_QUICKSTART.md") (Join-Path $BundleDir "docs\INTRANET_QUICKSTART.md")

$Hash = (Get-FileHash -Path $TarPath -Algorithm SHA256).Hash.ToLowerInvariant()
[System.IO.File]::WriteAllText(
    (Join-Path $BundleDir "SHA256SUMS.txt"),
    "$Hash  autofixflow-images.tar`n",
    [System.Text.UTF8Encoding]::new($false)
)

Write-Host "Offline bundle ready at: $BundleDir" -ForegroundColor Green
