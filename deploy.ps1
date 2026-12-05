$ErrorActionPreference = "Stop"

$env:GOOS = "linux"
$env:GOARCH = "arm"
$env:GOARM = "6"
$env:CGO_ENABLED = "0"

Write-Host "Building Kamaji..."
go build -o kamaji .
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host "Deploying Kamaji..."
scp ./kamaji admin@kamaji.local:~/
if ($LASTEXITCODE -ne 0) { exit 1 }

ssh admin@kamaji.local "chmod +x ~/kamaji"
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host "Deployment successful!" -ForegroundColor Green
