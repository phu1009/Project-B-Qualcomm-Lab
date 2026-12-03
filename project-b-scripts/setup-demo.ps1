<#
  Cài và chuẩn bị demo Project B (repo Project-A trên GitHub, nhánh feature/phase5-admin-demo) trên Windows.
  Chạy MỘT lần, trong PowerShell thường (không cần quyền admin):

      powershell -ExecutionPolicy Bypass -File .\setup-demo.ps1

  Script làm lần lượt:
    1. Kiểm tra Git, Node.js, Python, PostgreSQL.
    2. Clone repo (hoặc fetch nếu đã có), kéo mọi nhánh feature/*, chuyển sang
       feature/phase5-admin-demo (nhánh này đã gồm loan-scan-flow và student-expo-app).
       Nếu thư mục Code đã có sẵn mã nguồn (tải từ repo Project-B-Qualcomm-Lab) thì bỏ qua bước này.
    3. Tạo các file .env (hỏi mật khẩu user postgres một lần).
    4. Tạo database project_a, nạp dữ liệu gốc, chạy migration 001-018.
    5. npm ci cho backend, frontend, my-app.
    6. Tạo venv Python và cài gói cho service nhận diện, chép 2 file weights.
    7. npm run set-ip và npm run seed:demo.
  Chạy lại script lần nữa cũng an toàn: bước nào đã xong thì bỏ qua.
#>
param(
  [string]$RepoDir    = (Join-Path (Split-Path $PSScriptRoot -Parent) 'Code'),
  [string]$WeightsDir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'weights'),
  [string]$VenvDir    = 'C:\venvs\project-b',
  [string]$SqlFile    = (Join-Path $PSScriptRoot 'project_b_any_pg.sql'),
  [string]$Branch     = 'feature/phase5-admin-demo'
)

$ErrorActionPreference = 'Stop'
$RepoUrl = 'https://github.com/lanhathuy1082005/Project-A.git'
$utf8 = New-Object System.Text.UTF8Encoding $false

function Step($text) { Write-Host ''; Write-Host "==> $text" -ForegroundColor Cyan }
function Ok($text)   { Write-Host "    $text" -ForegroundColor Green }
function Note($text) { Write-Host "    $text" -ForegroundColor Yellow }
function Fail($text) { Write-Host ''; Write-Host "LOI: $text" -ForegroundColor Red; exit 1 }

# Chạy lệnh ngoài; dừng script nếu lệnh trả mã lỗi.
function Run([string]$exe, [string[]]$argList, [string]$where) {
  if ($where) { Push-Location $where }
  try {
    & $exe @argList
    if ($LASTEXITCODE -ne 0) { throw "Lenh that bai ($LASTEXITCODE): $exe $($argList -join ' ')" }
  } finally { if ($where) { Pop-Location } }
}

function Read-EnvValue([string]$file, [string]$key) {
  if (-not (Test-Path $file)) { return $null }
  foreach ($line in [IO.File]::ReadAllLines($file)) {
    if ($line -match "^\s*$key\s*=(.*)$") {
      $value = $Matches[1].Trim()
      if ($value -match "^'(.*)'$" -or $value -match '^"(.*)"$') { $value = $Matches[1] }
      return $value
    }
  }
  return $null
}

# Đặt KEY=value trong file .env (giữ nguyên các dòng khác), ghi UTF-8 không BOM.
function Set-EnvValue([string]$file, [string]$key, [string]$value) {
  $lines = New-Object System.Collections.Generic.List[string]
  if (Test-Path $file) { $lines.AddRange([string[]][IO.File]::ReadAllLines($file)) }
  $found = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "^\s*$key\s*=") { $lines[$i] = "$key=$value"; $found = $true }
  }
  if (-not $found) { $lines.Add("$key=$value") }
  [IO.File]::WriteAllText($file, (($lines -join "`r`n") + "`r`n"), $utf8)
}

function New-Secret([int]$bytes = 32) {
  $buffer = New-Object byte[] $bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buffer)
  return ([BitConverter]::ToString($buffer) -replace '-', '').ToLower()
}

function Copy-EnvExample([string]$dir) {
  $envFile = Join-Path $dir '.env'
  if (-not (Test-Path $envFile)) { Copy-Item (Join-Path $dir '.env.example') $envFile; Ok "Da tao $envFile" }
  return $envFile
}

# ─── 1. Công cụ cần có ─────────────────────────────────────────────────────
Step 'Kiem tra Git, Node.js, Python, PostgreSQL'
foreach ($tool in 'git', 'node', 'npm') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Fail "Khong tim thay $tool. Cai dat roi mo lai PowerShell." }
}
$nodeMajor = [int]((& node --version).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 22) { Note "Node.js $(& node --version): README yeu cau Node 22 tro len." } else { Ok "Node.js $(& node --version)" }

$pyCmd = $null; $pyArgs = @()
if (Get-Command py -ErrorAction SilentlyContinue) {
  foreach ($v in '3.12', '3.13', '3.11') {
    # qua cmd để lỗi "không có bản này" không thành lỗi PowerShell
    $found = cmd /c "py -$v --version 2>nul"
    if ($LASTEXITCODE -eq 0 -and "$found" -match 'Python 3') { $pyCmd = 'py'; $pyArgs = @("-$v"); break }
  }
}
if (-not $pyCmd -and (Get-Command python -ErrorAction SilentlyContinue)) { $pyCmd = 'python' }
if (-not $pyCmd) { Fail 'Khong tim thay Python 3.11-3.13.' }
Ok ("Python: " + (& $pyCmd @pyArgs --version))

$psql = (Get-Command psql -ErrorAction SilentlyContinue).Source
if (-not $psql) {
  $psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue |
    Sort-Object { $n = 0; [void][int]::TryParse($_.Directory.Parent.Name, [ref]$n); $n } -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $psql) { Fail 'Khong tim thay psql.exe (PostgreSQL).' }
$pgBin = Split-Path $psql
$pgMajor = [int](([regex]'(\d+)').Match((& $psql --version)).Groups[1].Value)
Ok "PostgreSQL $pgMajor ($pgBin)"

# ─── 2. Mã nguồn ───────────────────────────────────────────────────────────
Step "Lay ma nguon vao $RepoDir"
if ((Test-Path (Join-Path $RepoDir 'backend')) -and -not (Test-Path (Join-Path $RepoDir '.git'))) {
  # Tai ve tu repo Project-B-Qualcomm-Lab: ma nguon da nam san trong Code, khong can clone.
  Ok "Ma nguon da co san trong $RepoDir, bo qua buoc git."
} else {
  if (-not (Test-Path (Join-Path $RepoDir '.git'))) {
    Run git @('clone', $RepoUrl, $RepoDir)
  }
  $dirty = & git -C $RepoDir status --porcelain --untracked-files=no
  if ($dirty) { Fail "Repo co thay doi chua commit:`n$dirty`nCommit hoac stash truoc, roi chay lai." }
  Run git @('-C', $RepoDir, 'fetch', 'origin', '+refs/heads/feature/*:refs/remotes/origin/feature/*', '+refs/heads/main:refs/remotes/origin/main')
  $features = & git -C $RepoDir for-each-ref --format='%(refname:strip=3)' 'refs/remotes/origin/feature/'
  foreach ($name in $features) {
    & git -C $RepoDir show-ref --verify --quiet "refs/heads/$name"
    if ($LASTEXITCODE -ne 0) {
      Run git @('-C', $RepoDir, 'branch', '--track', $name, "origin/$name") | Out-Null
      Ok "Tao nhanh $name"
    } else {
      Run git @('-C', $RepoDir, 'checkout', '-q', $name)
      & git -C $RepoDir merge --ff-only -q "origin/$name"
      if ($LASTEXITCODE -ne 0) { Note "$name co commit rieng tren may, khong cap nhat tu dong." } else { Ok "Cap nhat $name" }
    }
  }
  Run git @('-C', $RepoDir, 'checkout', '-q', $Branch)
  Ok ("Dang o nhanh " + (& git -C $RepoDir rev-parse --abbrev-ref HEAD) + ' @ ' + (& git -C $RepoDir log -1 --format='%h %s'))
}

$backend  = Join-Path $RepoDir 'backend'
$frontend = Join-Path $RepoDir 'frontend'
$app      = Join-Path $RepoDir 'my-app'
$faceDir  = Join-Path $backend 'services\face'

# ─── 3. File .env ──────────────────────────────────────────────────────────
Step 'Tao cac file .env'
$backendEnv = Copy-EnvExample $backend
Copy-EnvExample $frontend | Out-Null
Copy-EnvExample $app | Out-Null

$dbUser = Read-EnvValue $backendEnv 'DB_USER'; if (-not $dbUser) { $dbUser = 'postgres' }
$dbName = Read-EnvValue $backendEnv 'DB_NAME'; if (-not $dbName) { $dbName = 'project_a' }
$dbPass = Read-EnvValue $backendEnv 'DB_PASSWORD'
if (-not $dbPass -or $dbPass -eq 'your_db_password_here') {
  $secure = Read-Host "Mat khau cua user '$dbUser' trong PostgreSQL" -AsSecureString
  $dbPass = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
  # dotenv cắt giá trị ở dấu ' #' nếu không có nháy, nên bọc mật khẩu trong nháy
  if ($dbPass -match "'") { $quoted = '"' + $dbPass + '"' } else { $quoted = "'" + $dbPass + "'" }
  Set-EnvValue $backendEnv 'DB_PASSWORD' $quoted
}
if ((Read-EnvValue $backendEnv 'SESSION_SECRET') -match '^(your_long_random_secret_here)?$') { Set-EnvValue $backendEnv 'SESSION_SECRET' (New-Secret) }
if ((Read-EnvValue $backendEnv 'KIOSK_KEY') -match '^(change-me-to-a-long-random-string)?$') { Set-EnvValue $backendEnv 'KIOSK_KEY' (New-Secret 16) }
Ok "backend\.env: DB_NAME=$dbName, KIOSK_KEY = $(Read-EnvValue $backendEnv 'KIOSK_KEY') (nhap tren may tinh bang kiosk)"

# ─── 4. Database ───────────────────────────────────────────────────────────
Step "Database $dbName"
$env:PGPASSWORD = $dbPass
$pgArgs = @('-h', 'localhost', '-U', $dbUser, '-v', 'ON_ERROR_STOP=1')
$exists = & $psql @pgArgs -d postgres -tAc "select 1 from pg_database where datname = '$dbName'"
if ($LASTEXITCODE -ne 0) { Fail 'Khong ket noi duoc PostgreSQL. Kiem tra service PostgreSQL dang chay va mat khau dung.' }
if ($exists -ne '1') { Run (Join-Path $pgBin 'createdb.exe') @('-h', 'localhost', '-U', $dbUser, $dbName); Ok "Tao database $dbName" }

$hasUsers = & $psql @pgArgs -d $dbName -tAc "select to_regclass('public.users') is not null"
if ($hasUsers -ne 't') {
  $dump = Join-Path $RepoDir 'database\project_a.dump'
  if ($pgMajor -ge 18) {
    Run (Join-Path $pgBin 'pg_restore.exe') @('-h', 'localhost', '-U', $dbUser, '-d', $dbName, '--no-owner', '--no-privileges', $dump)
  } elseif (Test-Path $SqlFile) {
    Note "PostgreSQL $pgMajor khong doc duoc project_a.dump (tao bang ban 18); dung $SqlFile thay the."
    Run $psql ($pgArgs + @('-q', '-d', $dbName, '-f', $SqlFile))
  } else {
    Fail "PostgreSQL $pgMajor qua cu cho project_a.dump. Dat project_b_any_pg.sql canh script nay roi chay lai."
  }
  Ok 'Da nap du lieu goc'
}
$hasKit = & $psql @pgArgs -d $dbName -tAc "select to_regclass('public.kit_types') is not null"
if ($hasKit -ne 't') {
  # 001-003 tự có BEGIN/COMMIT nên runner không chạy chúng; nạp bằng psql trước khi migrate.
  foreach ($m in '001_scan_and_kit_slots', '002_kit_scans', '003_single_item_scans') {
    Run $psql ($pgArgs + @('-q', '-d', $dbName, '-f', (Join-Path $RepoDir "database\migrations\$m.sql")))
  }
  & $psql @pgArgs -d $dbName -qc 'drop table if exists schema_migrations' | Out-Null
  Ok 'Da chay tay migration 001-003'
}

# ─── 5. Node ───────────────────────────────────────────────────────────────
foreach ($dir in $backend, $frontend, $app) {
  Step "npm ci trong $(Split-Path $dir -Leaf)"
  Run npm @('ci', '--no-audit', '--no-fund') $dir
}
Step 'Migration'
Run npm @('run', 'migrate') $backend

# ─── 6. Python ─────────────────────────────────────────────────────────────
Step "Python venv $VenvDir"
$venvPy = Join-Path $VenvDir 'Scripts\python.exe'
if (-not (Test-Path $venvPy)) { Run $pyCmd ($pyArgs + @('-m', 'venv', $VenvDir)) }
Run $venvPy @('-m', 'pip', 'install', '--upgrade', 'pip', '-q')
Note 'Cai torch, tensorflow, deepface, rfdetr: lan dau mat 5-15 phut.'
Run $venvPy @('-m', 'pip', 'install', 'deepface==0.0.99', 'rfdetr==1.12.1', 'fastapi', 'uvicorn',
              'python-dotenv', 'pillow', 'numpy', 'torch', 'tensorflow', 'tf-keras')

$weightsTarget = Join-Path $faceDir 'scan_weights'
foreach ($w in 'kit_weights.pt', 'single_items_weights.pt') {
  $dest = Join-Path $weightsTarget $w
  $src = Join-Path $WeightsDir $w
  if (Test-Path $dest) { Ok "$w da co" }
  elseif (Test-Path $src) { Copy-Item $src $dest; Ok "Chep $w" }
  else { Note "Chua co ${w}: chep file vao $weightsTarget (service Python khong chay neu thieu)." }
}

# ─── 7. IP và dữ liệu demo ─────────────────────────────────────────────────
Step 'set-ip va seed:demo'
Run npm @('run', 'set-ip') $backend
Run npm @('run', 'seed:demo') $backend

Write-Host ''
Write-Host 'Xong. Moi lan demo: chay start-demo.ps1 (mo 4 cua so: Python, backend, web, app).' -ForegroundColor Green
Write-Host 'Lan dau can mo firewall (PowerShell Run as administrator):' -ForegroundColor Green
Write-Host '  New-NetFirewallRule -DisplayName "Project-B demo" -Direction Inbound -Protocol TCP -LocalPort 3000,3443,5173,8081 -Action Allow -Profile Private'
