$ErrorActionPreference = "SilentlyContinue"

$RepoRoot = $PSScriptRoot
$PgBin = "d:\Sem-05\Fst\pgsql\bin"
$PgData = "d:\Sem-05\Fst\pgsql\data"
$PidFile = Join-Path $RepoRoot ".slate-pids.json"

Write-Host "[..] Stopping Slate services..." -ForegroundColor Cyan

if (Test-Path $PidFile) {
  $pids = Get-Content $PidFile -Raw | ConvertFrom-Json
  foreach ($prop in $pids.PSObject.Properties) {
    $name = $prop.Name
    $procId = [int]$prop.Value
    if ($name -eq "postgres") {
      Write-Host "  Stopping PostgreSQL (PID $procId)..."
      & (Join-Path $PgBin "pg_ctl.exe") -D $PgData -m fast stop | Out-Null
    } else {
      Write-Host "  Stopping $name (PID $procId)..."
      & taskkill.exe /PID $procId /T /F | Out-Null
    }
  }
  Remove-Item $PidFile -Force
} else {
  Write-Host "  No .slate-pids.json found; stopping any running Slate ports/processes..." -ForegroundColor Yellow
  & (Join-Path $PgBin "pg_ctl.exe") -D $PgData -m fast stop | Out-Null
  foreach ($port in @(5173, 4000, 6380)) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen
    foreach ($c in $conns) {
      if ($c.OwningProcess -gt 0) {
        & taskkill.exe /PID $c.OwningProcess /T /F | Out-Null
      }
    }
  }
}

Write-Host "[OK] All Slate services stopped." -ForegroundColor Green
