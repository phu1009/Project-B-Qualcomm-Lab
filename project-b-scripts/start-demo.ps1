<#
  Bật demo Project B: mỗi service một cửa sổ PowerShell, theo đúng thứ tự trong README.
  Chạy sau setup-demo.ps1, mỗi lần demo:

      powershell -ExecutionPolicy Bypass -File .\start-demo.ps1

  -StartsIn 60   lớp demo bắt đầu sau 60 phút (mặc định: bắt đầu ngay)
  -NoSeed        không tạo lại lớp demo
#>
param(
  [string]$RepoDir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'Code'),
  [string]$VenvDir = 'C:\venvs\project-b',
  [int]$StartsIn = 0,
  [switch]$NoSeed
)

$ErrorActionPreference = 'Stop'
$backend = Join-Path $RepoDir 'backend'
$venvPy = Join-Path $VenvDir 'Scripts\python.exe'
if (-not (Test-Path (Join-Path $backend '.env'))) { Write-Host 'Chua chay setup-demo.ps1.' -ForegroundColor Red; exit 1 }
if (-not (Test-Path $venvPy)) { Write-Host "Khong thay $venvPy. Chay setup-demo.ps1 truoc." -ForegroundColor Red; exit 1 }

function Run-Here([string[]]$npmArgs) {
  Push-Location $backend
  try { & npm @npmArgs; if ($LASTEXITCODE -ne 0) { throw "npm $($npmArgs -join ' ') that bai" } } finally { Pop-Location }
}

# Cài lại thư viện npm khi package.json mới hơn lần cài trước (ví dụ sau khi kéo code mới).
function Sync-Deps([string]$dir) {
  $pkg = Join-Path $dir 'package.json'
  $stamp = Join-Path $dir 'node_modules\.package-lock.json'
  if ((Test-Path $stamp) -and ((Get-Item $pkg).LastWriteTime -le (Get-Item $stamp).LastWriteTime)) { return }
  Write-Host "==> npm install ($(Split-Path $dir -Leaf))" -ForegroundColor Cyan
  Push-Location $dir
  try { & npm install --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw "npm install that bai trong $dir" } } finally { Pop-Location }
}

# Mở một cửa sổ PowerShell mới, đặt tiêu đề, chạy lệnh và giữ cửa sổ mở.
function Open-Window([string]$title, [string]$dir, [string]$command) {
  $script = "`$host.UI.RawUI.WindowTitle = '$title'; Set-Location '$dir'; $command"
  Start-Process powershell -ArgumentList @('-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', $script) | Out-Null
  Write-Host "  Mo cua so: $title" -ForegroundColor Green
}

foreach ($part in @('backend', 'frontend', 'my-app')) { Sync-Deps (Join-Path $RepoDir $part) }

Write-Host '==> set-ip (IP LAN hien tai cho app va web)' -ForegroundColor Cyan
Run-Here @('run', 'set-ip')
Write-Host '==> migrate (cap nhat cau truc database neu co migration moi)' -ForegroundColor Cyan
Run-Here @('run', 'migrate')
if (-not $NoSeed) {
  Write-Host '==> seed:demo (thiet bi that; lop demo cho DEMO_TEACHER/DEMO_STUDENTS trong backend\.env)' -ForegroundColor Cyan
  if ($StartsIn -gt 0) { Run-Here @('run', 'seed:demo', '--', '--starts-in', "$StartsIn") } else { Run-Here @('run', 'seed:demo') }
}

Write-Host '==> Bat cac service' -ForegroundColor Cyan
Open-Window 'Project-B 1 - Python face + scan :8000' (Join-Path $backend 'services\face') "& '$venvPy' -m uvicorn face_service:app --host 127.0.0.1 --port 8000"
Write-Host '  Doi service Python nap model (cho den khi cua so do in "index ready")...'
$ready = $false
for ($i = 0; $i -lt 90 -and -not $ready; $i++) {
  Start-Sleep -Seconds 2
  try { $ready = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:8000/health').StatusCode -eq 200 } catch { }
}
if ($ready) { Write-Host '  Service Python da san sang.' -ForegroundColor Green }
else { Write-Host '  Service Python chua tra loi sau 3 phut; xem cua so cua no. Van bat tiep cac phan con lai.' -ForegroundColor Yellow }

# Buổi demo: kiosk cho check-in suốt 90 phút của lớp demo (mặc định chỉ đến 20 phút sau giờ vào lớp).
Open-Window 'Project-B 2 - Backend :3000' $backend '$env:ATTENDANCE_OPEN_AFTER_MIN = ''90''; npm run dev'
Start-Sleep -Seconds 4
Open-Window 'Project-B 3 - Admin web + kiosk :5173' (Join-Path $RepoDir 'frontend') 'npm run dev'
Open-Window 'Project-B 4 - App (Expo)' (Join-Path $RepoDir 'my-app') 'npx expo start -c --go'

$ip = ''
$appEnv = Join-Path $RepoDir 'my-app\.env'
if (Test-Path $appEnv) {
  $line = Select-String -Path $appEnv -Pattern '^EXPO_PUBLIC_API_URL=http://([^:]+):' | Select-Object -First 1
  if ($line) { $ip = $line.Matches[0].Groups[1].Value }
}
Write-Host ''
Write-Host 'Da bat 4 cua so.' -ForegroundColor Green
Write-Host "  Admin web : https://localhost:5173/admin   (dien thoai/tablet: https://${ip}:5173)"
Write-Host "  Kiosk     : https://${ip}:5173/kiosk  va  /face/register"
Write-Host '  App       : quet ma QR trong cua so Expo bang Expo Go'
Write-Host '  Tai khoan : admin, va cac tai khoan tao o trang Accounts cua admin web'
