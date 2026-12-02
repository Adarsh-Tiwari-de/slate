$ErrorActionPreference = "Stop"

$RepoRoot = $PSScriptRoot
$PgBin = "d:\Sem-05\Fst\pgsql\bin"
$PgData = "d:\Sem-05\Fst\pgsql\data"
$RedisExe = "d:\Sem-05\Fst\Redis-8.10.3-Windows-x64-msys2\redis-server.exe"
$PidFile = Join-Path $RepoRoot ".slate-pids.json"
$LogDir = Join-Path $RepoRoot "tmp\logs"

New-Item -ItemType Directory -Path $LogDir -Force | Out-Null

function Test-PortOpen([int]$Port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $client.Connect("127.0.0.1", $Port)
    return $true
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

$pids = @{}

# 1. PostgreSQL 17 (port 5432)
if (Test-PortOpen 5432) {
  Write-Host "[OK] PostgreSQL already running on port 5432" -ForegroundColor Green
} else {
  Write-Host "[..] Starting PostgreSQL 17 on port 5432..." -ForegroundColor Cyan
  $pgProc = Start-Process -FilePath (Join-Path $PgBin "postgres.exe") `
    -ArgumentList "-D `"$PgData`" -p 5432" `
    -RedirectStandardOutput (Join-Path $LogDir "postgres.out.log") `
    -RedirectStandardError (Join-Path $LogDir "postgres.err.log") `
    -WindowStyle Hidden -PassThru
  $pids["postgres"] = $pgProc.Id
  Start-Sleep -Seconds 2
}

# 2. Redis 8 (port 6380)
if (Test-PortOpen 6380) {
  Write-Host "[OK] Redis 8 already running on port 6380" -ForegroundColor Green
} else {
  Write-Host "[..] Starting Redis 8 on port 6380..." -ForegroundColor Cyan
  $redisProc = Start-Process -FilePath $RedisExe `
    -ArgumentList "--port 6380 --appendonly no" `
    -RedirectStandardOutput (Join-Path $LogDir "redis.out.log") `
    -RedirectStandardError (Join-Path $LogDir "redis.err.log") `
    -WindowStyle Hidden -PassThru
  $pids["redis"] = $redisProc.Id
  Start-Sleep -Seconds 1
}

# 3. API Server (port 4000)
if (Test-PortOpen 4000) {
  Write-Host "[OK] API server already running on port 4000" -ForegroundColor Green
} else {
  Write-Host "[..] Starting Slate API (port 4000)..." -ForegroundColor Cyan
  $apiProc = Start-Process -FilePath "powershell.exe" `
    -ArgumentList "-NoProfile -Command `"Set-Location '$RepoRoot'; pnpm dev:api`"" `
    -RedirectStandardOutput (Join-Path $LogDir "api.out.log") `
    -RedirectStandardError (Join-Path $LogDir "api.err.log") `
    -WindowStyle Hidden -PassThru
  $pids["api"] = $apiProc.Id
}

# 4. Background Worker
Write-Host "[..] Starting Slate Worker..." -ForegroundColor Cyan
$workerProc = Start-Process -FilePath "powershell.exe" `
  -ArgumentList "-NoProfile -Command `"Set-Location '$RepoRoot'; pnpm dev:worker`"" `
  -RedirectStandardOutput (Join-Path $LogDir "worker.out.log") `
  -RedirectStandardError (Join-Path $LogDir "worker.err.log") `
  -WindowStyle Hidden -PassThru
$pids["worker"] = $workerProc.Id

# 5. Web Frontend (port 5173)
if (Test-PortOpen 5173) {
  Write-Host "[OK] Web UI already running on port 5173" -ForegroundColor Green
} else {
  Write-Host "[..] Starting Slate Web UI (port 5173)..." -ForegroundColor Cyan
  $webProc = Start-Process -FilePath "powershell.exe" `
    -ArgumentList "-NoProfile -Command `"Set-Location '$RepoRoot'; pnpm dev:web`"" `
    -RedirectStandardOutput (Join-Path $LogDir "web.out.log") `
    -RedirectStandardError (Join-Path $LogDir "web.err.log") `
    -WindowStyle Hidden -PassThru
  $pids["web"] = $webProc.Id
}

$pids | ConvertTo-Json | Set-Content -Path $PidFile -Encoding UTF8

# Wait briefly and verify health
Start-Sleep -Seconds 4
$apiReady = Test-PortOpen 4000
$webReady = Test-PortOpen 5173

Write-Host ""
Write-Host "Slate startup complete:" -ForegroundColor Green
Write-Host "  Web UI : http://localhost:5173 $(if ($webReady) { '(UP)' } else { '(starting...)' })"
Write-Host "  API    : http://127.0.0.1:4000/health $(if ($apiReady) { '(UP)' } else { '(starting...)' })"
Write-Host "  Logs   : $LogDir"
Write-Host "  Stop   : .\stop-slate.ps1"
