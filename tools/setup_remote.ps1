$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$toolsDir = Join-Path $Root 'tools'
$node = Join-Path $toolsDir 'node\node.exe'
$ng = Join-Path $toolsDir 'ngrok.exe'

if (-not (Test-Path $ng)) {
  Write-Host '正在下载 ngrok（约 12MB）...'
  $zip = Join-Path $env:TEMP 'ngrok-v3.zip'
  $ext = Join-Path $env:TEMP 'ngrok-v3-extract'
  Invoke-WebRequest -Uri 'https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip' -OutFile $zip -UseBasicParsing
  Remove-Item $ext -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive -Path $zip -DestinationPath $ext -Force
  Copy-Item (Join-Path $ext 'ngrok.exe') $ng -Force
  Write-Host 'ngrok 已就绪。'
}

$cfg = Join-Path $toolsDir 'public_server.txt'
$fixed = ''
if (Test-Path $cfg) { $fixed = (Get-Content $cfg -Raw -Encoding UTF8).Trim() }

Write-Host ''
Write-Host '=== 固定域名配置（只需做一次） ==='
Write-Host '1) 打开 https://dashboard.ngrok.com/get-started/your-authtoken 复制 Authtoken'
Write-Host '2) 打开 https://dashboard.ngrok.com/domains 领取/查看你的固定域名（形如 xxxx.ngrok-free.app）'
Write-Host ''
$token = Read-Host '粘贴 Authtoken（已配置过可直接回车跳过）'
if ($token) {
  & $ng config add-authtoken $token.Trim()
  if ($LASTEXITCODE -ne 0) { throw 'ngrok authtoken 配置失败' }
}

$domain = Read-Host '粘贴固定域名（例如 xxxx.ngrok-free.app）'
if (-not $domain) { $domain = $fixed }
if (-not $domain) { throw '没有填写域名' }
$domain = $domain.Trim()
$domain = $domain -replace '^https?://', ''
$domain = $domain.TrimEnd('/')
$url = "https://$domain"
if ($url -notmatch '^https://[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$') { throw "域名格式不对：$domain" }

[IO.File]::WriteAllText($cfg, $url, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "已保存固定地址：$url"

Write-Host '正在重新打包网页 bundle...'
& $node (Join-Path $toolsDir 'bundle.mjs')
if ($LASTEXITCODE -ne 0) { throw 'bundle 失败' }

$py = $null
foreach ($p in @('C:\Users\admin\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe', (Get-Command python -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -ErrorAction SilentlyContinue))) {
  if ($p -and (Test-Path $p)) { $py = $p; break }
}
if (-not $py) { throw '未找到 python，请手动运行 tools\build_apk.py' }
Write-Host '正在重打 APK（内置固定地址）...'
& $py (Join-Path $toolsDir 'build_apk.py')
if ($LASTEXITCODE -ne 0) { throw 'APK 打包失败' }

$ver = (Select-String -Path (Join-Path $toolsDir 'build_apk.py') -Pattern "VERSION = '([^']+)'" | Select-Object -First 1).Matches[0].Groups[1].Value
$src = Join-Path $Root "dist\澧县狂欢麻将-v$ver.apk"
$dst = Join-Path $Root "release\澧县狂欢麻将-APK-v$ver.apk"
if (Test-Path $src) { Copy-Item $src $dst -Force }
Write-Host ''
Write-Host "配置完成！新 APK：$dst"
Write-Host '把这个新 APK 发给朋友安装（以后不用再发链接）。'
Write-Host '你以后只需双击 release\启动远程联机.bat，固定地址一直不变。'
Read-Host '按回车关闭'
