$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$BundleDir = Join-Path $RootDir "offline_bundle"
$TarPath = Join-Path $BundleDir "autofixflow-images.tar"
$BuilderTarPath = Join-Path $BundleDir "autofixflow-frontend-builder.tar"
$FrontendSrcDir = Join-Path $RootDir "frontend"
$FrontendDstDir = Join-Path $BundleDir "frontend"

Write-Host "[1/6] Preparing offline bundle directory: $BundleDir" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $BundleDir | Out-Null
New-Item -ItemType Directory -Force -Path $FrontendDstDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $BundleDir "scripts\intranet_glue") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $BundleDir "docs") | Out-Null

# Enforce legacy builder (Docker 18 compatibility check)
$env:DOCKER_BUILDKIT = "0"
$env:COMPOSE_DOCKER_CLI_BUILD = "0"

Write-Host "[2/6] Building autofixflow-frontend, frontend-builder, backend, and worker images (BuildKit disabled)..." -ForegroundColor Cyan
docker build --target builder -t autofixflow-frontend-builder:latest $FrontendSrcDir
if ($LASTEXITCODE -ne 0) { throw "Failed to build autofixflow-frontend-builder" }

docker build -t autofixflow-frontend:latest $FrontendSrcDir
if ($LASTEXITCODE -ne 0) { throw "Failed to build autofixflow-frontend" }

docker build -t autofixflow-backend:latest (Join-Path $RootDir "backend")
if ($LASTEXITCODE -ne 0) { throw "Failed to build autofixflow-backend" }

docker build -t autofixflow-worker:latest (Join-Path $RootDir "worker")
if ($LASTEXITCODE -ne 0) { throw "Failed to build autofixflow-worker" }

Write-Host "[3/6] Pulling base service images (postgres:15-bullseye, valkey/valkey:7.2)..." -ForegroundColor Cyan
docker pull postgres:15-bullseye
if ($LASTEXITCODE -ne 0) { throw "Failed to pull postgres:15-bullseye" }

docker pull valkey/valkey:7.2
if ($LASTEXITCODE -ne 0) { throw "Failed to pull valkey/valkey:7.2" }

Write-Host "[4/6] Exporting runtime images -> $TarPath ..." -ForegroundColor Cyan
docker save -o $TarPath `
    autofixflow-frontend:latest `
    autofixflow-backend:latest `
    autofixflow-worker:latest `
    postgres:15-bullseye `
    valkey/valkey:7.2
if ($LASTEXITCODE -ne 0) { throw "docker save runtime images failed" }

Write-Host "[5/6] Exporting Linux frontend builder image -> $BuilderTarPath ..." -ForegroundColor Cyan
docker save -o $BuilderTarPath autofixflow-frontend-builder:latest
if ($LASTEXITCODE -ne 0) { throw "docker save frontend-builder failed" }

Write-Host "[6/6] Copying Compose v1 templates, frontend source (no node_modules), glue scripts, and SHA256SUMS.txt..." -ForegroundColor Cyan
Copy-Item -Force (Join-Path $RootDir "docker-compose.prod.yml") $BundleDir
Copy-Item -Force (Join-Path $RootDir "docker-compose.runner.yml") $BundleDir
Copy-Item -Force (Join-Path $RootDir ".env.prod.example") $BundleDir
Copy-Item -Force (Join-Path $RootDir ".env.runner.example") $BundleDir
Copy-Item -Force (Join-Path $RootDir "scripts\import_offline_bundle.sh") (Join-Path $BundleDir "import_offline_bundle.sh")
Copy-Item -Force (Join-Path $RootDir "scripts\rebuild_frontend_offline.sh") (Join-Path $BundleDir "rebuild_frontend_offline.sh")
Copy-Item -Force (Join-Path $RootDir "scripts\intranet_glue\*") (Join-Path $BundleDir "scripts\intranet_glue\")
Copy-Item -Force (Join-Path $RootDir "docs\INTRANET_QUICKSTART.md") (Join-Path $BundleDir "docs\INTRANET_QUICKSTART.md")

# Copy clean frontend sources for intranet offline rebuilds (exclude Windows node_modules & dist)
Copy-Item -Recurse -Force (Join-Path $FrontendSrcDir "src") (Join-Path $FrontendDstDir "src")
Copy-Item -Recurse -Force (Join-Path $FrontendSrcDir "public") (Join-Path $FrontendDstDir "public")
$FrontendFiles = @(
    "index.html",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.node.json",
    "vite.config.ts",
    "tailwind.config.js",
    "postcss.config.js",
    "nginx.conf",
    "config.prod.js"
)
foreach ($f in $FrontendFiles) {
    $srcFile = Join-Path $FrontendSrcDir $f
    if (Test-Path $srcFile) {
        Copy-Item -Force $srcFile (Join-Path $FrontendDstDir $f)
    }
}

$HashRuntime = (Get-FileHash -Path $TarPath -Algorithm SHA256).Hash.ToLowerInvariant()
$HashBuilder = (Get-FileHash -Path $BuilderTarPath -Algorithm SHA256).Hash.ToLowerInvariant()
$Checksums = "$HashRuntime  autofixflow-images.tar`n$HashBuilder  autofixflow-frontend-builder.tar`n"
[System.IO.File]::WriteAllText(
    (Join-Path $BundleDir "SHA256SUMS.txt"),
    $Checksums,
    [System.Text.UTF8Encoding]::new($false)
)

Write-Host "Offline bundle ready at: $BundleDir" -ForegroundColor Green
