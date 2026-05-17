$ErrorActionPreference = 'Stop'

$port = if ($env:PORT) { [int]$env:PORT } else { 3000 }
$entrypoint = 'dist/apps/api/apps/api/src/main.js'

Write-Host "Building API..."
npm run api:build
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

$listeners = @()
try {
  $listeners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop
} catch {
  $listeners = @()
}

$pids = $listeners |
  Select-Object -ExpandProperty OwningProcess -Unique |
  Where-Object { $_ -and $_ -gt 0 }

foreach ($processId in $pids) {
  $process = Get-Process -Id $processId -ErrorAction SilentlyContinue
  if (-not $process) {
    continue
  }

  if ($process.ProcessName -ne 'node') {
    throw "Port $port is already in use by non-node process '$($process.ProcessName)' (PID $processId). Stop it manually or set PORT to a different value."
  }

  Write-Host "Stopping existing API process on port $port (PID $processId)..."
  Stop-Process -Id $processId -Force
}

Write-Host "Starting API on port $port..."
node $entrypoint
