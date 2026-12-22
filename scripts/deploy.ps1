$ErrorActionPreference = "Stop"
$pi = "admin@kamaji.local"
$dashboard = "frontend/apps/dashboard-v2/dist"
$binary = New-TemporaryFile
$previous = $env:GOOS, $env:GOARCH, $env:GOARM, $env:CGO_ENABLED

Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    Write-Host "Building dashboard V2..."
    npm ci
    if ($LASTEXITCODE) { throw "Installing workspace dependencies failed." }
    npm run build -w dashboard-v2
    if ($LASTEXITCODE) { throw "Building dashboard V2 failed." }

    Write-Host "Building Kamaji for Linux ARMv6..."
    $env:GOOS = "linux"
    $env:GOARCH = "arm"
    $env:GOARM = "6"
    $env:CGO_ENABLED = "0"
    go -C backend build -buildvcs=false -o $binary.FullName .
    if ($LASTEXITCODE) { throw "Building Kamaji failed." }

    Write-Host "Uploading to $pi..."
    ssh $pi "mkdir -p ~/.kamaji/dashboard/assets"
    if ($LASTEXITCODE) { throw "Preparing the dashboard directory failed." }
    scp -r "$dashboard/assets" "${pi}:~/.kamaji/dashboard/"
    if ($LASTEXITCODE) { throw "Uploading dashboard assets failed." }
    scp "$dashboard/index.html" "${pi}:~/.kamaji/dashboard/index.html.new"
    if ($LASTEXITCODE) { throw "Uploading the dashboard entry point failed." }
    scp frontend/default/floorplan.json "${pi}:~/.kamaji/floorplan.default.json"
    if ($LASTEXITCODE) { throw "Uploading the default floorplan failed." }
    scp $binary.FullName "${pi}:~/kamaji.new"
    if ($LASTEXITCODE) { throw "Uploading Kamaji failed." }

    # Authenticate before replacing anything in use. Publish V2 only after restarting Go.
    ssh -t $pi "sudo -v && cp -n ~/.kamaji/floorplan.default.json ~/.kamaji/floorplan.json && chmod +x ~/kamaji.new && mv ~/kamaji.new ~/kamaji && sudo systemctl restart kamaji.service && systemctl is-active --quiet kamaji.service && mv ~/.kamaji/dashboard/index.html.new ~/.kamaji/dashboard/index.html"
    if ($LASTEXITCODE) { throw "Activating Kamaji and dashboard V2 failed." }

    Write-Host "Deployed dashboard V2 to http://kamaji.local:8080" -ForegroundColor Green
} finally {
    $env:GOOS, $env:GOARCH, $env:GOARM, $env:CGO_ENABLED = $previous
    Remove-Item -LiteralPath $binary.FullName
    Pop-Location
}
