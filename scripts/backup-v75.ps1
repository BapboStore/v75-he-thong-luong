# =====================================================================
# Sao luu tu dong V75 (v0.48.1) - DB (pg_dump) + file Storage
# ---------------------------------------------------------------------
# Chay tay :  powershell -ExecutionPolicy Bypass -File scripts\backup-v75.ps1
# Tu dong  :  Task Scheduler "V75 Backup" (xem docs/BACKUP.md)
# Cau hinh :  .env.backup (gitignored) - xem .env.backup.example
# Giu lai  :  30 ban hang ngay moi nhat + ban dau tien moi thang (24 thang)
# =====================================================================
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env.backup'
if (-not (Test-Path $envFile)) { throw "Khong thay $envFile" }
Get-Content $envFile -Encoding UTF8 | ForEach-Object {
  if ($_ -match '^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$') { Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim() }
}

$dir = if ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { 'G:\Data\V75-Backup' }
$dbDir = Join-Path $dir 'db'
$monthDir = Join-Path $dir 'monthly'
New-Item -ItemType Directory -Force $dbDir, $monthDir | Out-Null
$log = Join-Path $dir 'backup.log'
function Write-Log($msg) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $msg"; Add-Content -Path $log -Value $line -Encoding UTF8; Write-Output $line }

$pgBin = if ($env:PG_BIN) { $env:PG_BIN } else { 'C:\Program Files\PostgreSQL\17\bin' }
$pgDump = Join-Path $pgBin 'pg_dump.exe'
$pgRestore = Join-Path $pgBin 'pg_restore.exe'
$status = 'OK'

try {
  # ---------- 1. DB ----------
  $stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
  $out = Join-Path $dbDir "v75_$stamp.dump"
  $part = "$out.part"
  $env:PGPASSWORD = $env:DB_PASSWORD
  & $pgDump -h $env:DB_HOST -p 5432 -U $env:DB_USER -d postgres -Fc -n public -n auth -n storage --no-owner --no-privileges -f $part
  if ($LASTEXITCODE -ne 0) { throw "pg_dump loi (exit $LASTEXITCODE)" }
  Remove-Item Env:PGPASSWORD

  # Kiem tra ban dump doc duoc va co du bang chinh
  $list = & $pgRestore -l $part
  if ($LASTEXITCODE -ne 0) { throw 'pg_restore -l khong doc duoc ban dump' }
  foreach ($t in @('public salary_records', 'public employees', 'public users', 'auth users')) {
    if (-not ($list | Select-String -SimpleMatch "TABLE DATA $t ")) { throw "Ban dump thieu bang $t" }
  }
  Move-Item $part $out
  $sizeKb = [int]((Get-Item $out).Length / 1KB)
  Write-Log "DB OK: $(Split-Path $out -Leaf) ($sizeKb KB)"

  # Ban dau tien cua thang -> copy sang monthly
  $monthKey = Get-Date -Format 'yyyy-MM'
  if (-not (Get-ChildItem $monthDir -Filter "v75_$monthKey-*.dump" -ErrorAction SilentlyContinue)) {
    Copy-Item $out $monthDir
    Write-Log "Luu ban thang $monthKey"
  }

  # Don ban cu
  Get-ChildItem $dbDir -Filter 'v75_*.dump' | Sort-Object Name -Descending | Select-Object -Skip 30 | Remove-Item -Force
  Get-ChildItem $dbDir -Filter '*.part' | Remove-Item -Force -ErrorAction SilentlyContinue
  Get-ChildItem $monthDir -Filter 'v75_*.dump' | Sort-Object Name -Descending | Select-Object -Skip 24 | Remove-Item -Force

  # ---------- 2. Storage ----------
  Push-Location $root
  try {
    $env:BACKUP_DIR = $dir
    $o = & node --env-file=.env.backup scripts/backup-storage.mjs 2>&1
    $code = $LASTEXITCODE
  } finally { Pop-Location }
  Write-Log ($o -join ' | ')
  if ($code -ne 0) { $status = "STORAGE LOI (exit $code)" }
} catch {
  $status = "LOI: $($_.Exception.Message)"
  Write-Log $status
}

Set-Content -Path (Join-Path $dir 'LAST_STATUS.txt') -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $status" -Encoding UTF8
if ($status -ne 'OK') { exit 1 }
