$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "Building dashboard..."
npm --prefix frontend ci
if ($LASTEXITCODE -ne 0) { exit 1 }
npm --prefix frontend run build -w dashboard
if ($LASTEXITCODE -ne 0) { exit 1 }

$env:GOOS = "linux"
$env:GOARCH = "arm"
$env:GOARM = "6"
$env:CGO_ENABLED = "0"

Write-Host "Building Kamaji..."
go build -buildvcs=false -o kamaji .
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host "Deploying Kamaji..."
ssh admin@kamaji.local "mkdir -p ~/.kamaji/dashboard/assets"
if ($LASTEXITCODE -ne 0) { exit 1 }
scp -r ./frontend/apps/dashboard/dist/assets admin@kamaji.local:~/.kamaji/dashboard/
if ($LASTEXITCODE -ne 0) { exit 1 }
scp ./frontend/apps/dashboard/dist/index.html admin@kamaji.local:~/.kamaji/dashboard/index.html.new
if ($LASTEXITCODE -ne 0) { exit 1 }
scp ./frontend/default/floorplan.json admin@kamaji.local:~/.kamaji/floorplan.default.json
if ($LASTEXITCODE -ne 0) { exit 1 }
ssh admin@kamaji.local "cp -n ~/.kamaji/floorplan.default.json ~/.kamaji/floorplan.json && mv ~/.kamaji/dashboard/index.html.new ~/.kamaji/dashboard/index.html"
if ($LASTEXITCODE -ne 0) { exit 1 }
scp ./kamaji admin@kamaji.local:~/
if ($LASTEXITCODE -ne 0) { exit 1 }

ssh admin@kamaji.local "chmod +x ~/kamaji"
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host "Deployment successful!" -ForegroundColor Green
