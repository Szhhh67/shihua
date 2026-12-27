# ==========================================================
#  下载封面.ps1
#  作用：把 data.js 里手写的 45 部剧的 TVmaze 封面下载到 images/ 文件夹，
#        并把 data.js 里的 poster 改成 images/剧id.jpg
#
#  用法（任选其一）：
#    1. 右键本文件 → “使用 PowerShell 运行”
#    2. 打开 PowerShell，cd 到这个文件夹，执行：
#         powershell -ExecutionPolicy Bypass -File .\下载封面.ps1
#
#  参数：
#    -DryRun   只列出将要下载的地址，不真的下载、不改文件
#    -DelayMs  每张之间的间隔，默认 150 毫秒（防止被限流）
#
#  说明：
#    - 只会把下载成功的那些改成图片路径，失败的保留原 TVmaze 地址
#    - 改之前会自动备份 data.js 为 data.js.bak
#    - 图片放在 images/ 里，发布时要连 images 文件夹一起上传
    - 只处理手写的 data.js（45 部）；自动生成的 shows.auto.js 里 1000 部用的是 TMDB 外链，不在这个脚本范围
# ==========================================================

param(
  [switch]$DryRun,
  [int]$DelayMs = 150,
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root     = $PSScriptRoot
$dataFile = Join-Path $root 'data.js'
$imgDir   = Join-Path $root 'images'
$ua       = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

if (-not (Test-Path $dataFile)) {
  Write-Host "没找到 data.js —— 请把这个脚本放在站点文件夹（和 index.html 同级）再运行。" -ForegroundColor Red
  if (-not $NoPause) { Read-Host "按回车退出" }
  exit 1
}

$text = Get-Content $dataFile -Raw -Encoding UTF8

# 按 "id: 'xxx'" 切成一段段，每段里取 id 和 poster
$blocks = $text -split "(?=\s*id: ')"
$items  = @()

foreach ($b in $blocks) {
  if ($b -match "id:\s*'([^']+)'")     { $id  = $Matches[1] } else { continue }
  if ($b -match "poster:\s*'([^']+)'") { $url = $Matches[1] } else { continue }
  $items += [pscustomobject]@{ Id = $id; Url = $url }
}

Write-Host ("在 data.js 里找到 {0} 部剧" -f $items.Count) -ForegroundColor Cyan
if ($items.Count -eq 0) { if (-not $NoPause) { Read-Host "没解析到数据，按回车退出" }; exit 1 }

if ($DryRun) {
  Write-Host "`n--- DryRun：只列清单，不下载 ---`n" -ForegroundColor Yellow
  $items | ForEach-Object { "{0,-18} {1}" -f $_.Id, $_.Url }
  exit 0
}

New-Item -ItemType Directory -Path $imgDir -Force | Out-Null

$ok = 0
$skip = 0
$fail = @()
$i = 0

foreach ($it in $items) {
  $i++
  $dest = Join-Path $imgDir ($it.Id + '.jpg')

  # 已经是本地路径（跑过一次了）就跳过
  if ($it.Url -notmatch '^https?://') {
    $skip++
    Write-Host ("[{0}/{1}] {2} —— 已是本地路径，跳过" -f $i, $items.Count, $it.Id) -ForegroundColor DarkGray
    continue
  }
  # 文件已存在且不是空的，也跳过
  if ((Test-Path $dest) -and ((Get-Item $dest).Length -gt 1000)) {
    $ok++
    Write-Host ("[{0}/{1}] {2} —— 已存在" -f $i, $items.Count, $it.Id) -ForegroundColor DarkGray
    continue
  }

  Write-Host ("[{0}/{1}] {2} ... " -f $i, $items.Count, $it.Id) -NoNewline
  try {
    Invoke-WebRequest -Uri $it.Url -OutFile $dest -UseBasicParsing -TimeoutSec 30 -UserAgent $ua
    $size = (Get-Item $dest).Length
    if ($size -lt 1000) { throw "只有 $size 字节，不像图片" }
    $ok++
    Write-Host ("OK {0:N0} KB" -f ($size / 1KB)) -ForegroundColor Green
  } catch {
    $fail += $it.Id
    if (Test-Path $dest) { Remove-Item $dest -Force -ErrorAction SilentlyContinue }
    Write-Host ("失败：{0}" -f $_.Exception.Message.Split("`n")[0]) -ForegroundColor Red
  }
  Start-Sleep -Milliseconds $DelayMs
}

# ---- 改写 data.js：只改下载成功的 ----
$new = $text
foreach ($it in $items) {
  if ($fail -contains $it.Id) { continue }
  if ($it.Url -notmatch '^https?://') { continue }
  $new = $new.Replace("poster: '" + $it.Url + "'", "poster: 'images/" + $it.Id + ".jpg'")
}

if ($new -ne $text) {
  Copy-Item $dataFile ($dataFile + '.bak') -Force
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($dataFile, $new, $utf8NoBom)
  Write-Host "`ndata.js 已改成 images/ 本地路径（原文件备份为 data.js.bak）" -ForegroundColor Cyan
} else {
  Write-Host "`ndata.js 没有需要改动的地方" -ForegroundColor DarkGray
}

# ---- 汇总 ----
$totalKB = 0
if (Test-Path $imgDir) {
  $totalKB = (Get-ChildItem $imgDir -Filter *.jpg | Measure-Object Length -Sum).Sum / 1KB
}

Write-Host "`n================ 完成 ================" -ForegroundColor Cyan
Write-Host ("成功 {0} 张，跳过 {1} 张，失败 {2} 张" -f $ok, $skip, $fail.Count)
Write-Host ("images/ 文件夹当前共 {0:N0} KB" -f $totalKB)
if ($fail.Count -gt 0) {
  Write-Host ("失败的：{0}" -f ($fail -join '、')) -ForegroundColor Yellow
  Write-Host "再运行一次脚本即可，已下好的会自动跳过。" -ForegroundColor Yellow
}
Write-Host "`n下一步：双击 index.html 确认封面正常，然后把整个文件夹（含 images）重新上传。" -ForegroundColor Green
if (-not $NoPause) { Read-Host "按回车退出" }
