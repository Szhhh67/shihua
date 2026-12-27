# ==========================================================
#  打包.ps1
#  作用：把要发布的东西打成一个干净的 zip，只含网页文件和图片，
#        自动排除脚本、备份、旧压缩包。
#
#  用法：
#    1. 右键本文件 → “使用 PowerShell 运行”
#    2. 或在 PowerShell 里：
#         powershell -ExecutionPolicy Bypass -File .\打包.ps1
#
#  产物：实话-部署包.zip  （index.html 在压缩包最外层）
#        直接把这个 zip 拖进 Netlify / EdgeOne Pages 即可
# ==========================================================

param(
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'

$root    = $PSScriptRoot
$zipName = '实话-部署包.zip'
$zipPath = Join-Path $root $zipName
$imgDir  = Join-Path $root 'images'

Write-Host "`n=== 打包开始 ===`n" -ForegroundColor Cyan

if (-not (Test-Path (Join-Path $root 'index.html'))) {
  Write-Host "这个文件夹里没有 index.html —— 请把脚本放在站点文件夹里再运行。" -ForegroundColor Red
  if (-not $NoPause) { Read-Host "按回车退出" }
  exit 1
}

# ---- 收集要发布的文件：只认网页相关的扩展名，脚本/备份/压缩包一律排除 ----
$exts = @('.html', '.css', '.js', '.md', '.json', '.png', '.jpg', '.jpeg', '.svg', '.ico', '.webp')
$files = Get-ChildItem $root -File | Where-Object {
  ($exts -contains $_.Extension.ToLower()) -and
  ($_.Name -ne $zipName)
}

if ($files.Count -eq 0) {
  Write-Host "没找到可发布的文件。" -ForegroundColor Red
  if (-not $NoPause) { Read-Host "按回车退出" }
  exit 1
}

$targets = @($files.FullName)
if (Test-Path $imgDir) {
  $imgCount = (Get-ChildItem $imgDir -File -ErrorAction SilentlyContinue).Count
  if ($imgCount -gt 0) {
    $targets += $imgDir
    Write-Host ("images/ 里共 {0} 张图，会一起打进去" -f $imgCount) -ForegroundColor Green
  } else {
    Write-Host "images/ 是空的，跳过" -ForegroundColor Yellow
  }
} else {
  Write-Host "还没有 images/ 文件夹（封面还是外链 TVmaze 地址）" -ForegroundColor Yellow
}

# ---- 先做几项体检 ----
$dataText = if (Test-Path (Join-Path $root 'data.js')) {
  Get-Content (Join-Path $root 'data.js') -Raw -Encoding UTF8
} else { '' }

$localPosters = ([regex]::Matches($dataText, "poster:\s*'images/")).Count
$remotePosters = ([regex]::Matches($dataText, "poster:\s*'https?://")).Count
$missing = 0
if (Test-Path $imgDir) {
  foreach ($m in [regex]::Matches($dataText, "poster:\s*'images/([^']+)'")) {
    if (-not (Test-Path (Join-Path $imgDir $m.Groups[1].Value))) { $missing++ }
  }
}

Write-Host "`n--- 体检 ---" -ForegroundColor Cyan
Write-Host ("data.js 里：本地封面 {0} 个，外链封面 {1} 个" -f $localPosters, $remotePosters)
if ($remotePosters -gt 0) {
  Write-Host "  提示：还有外链封面，想全部本地化就先跑一遍「下载封面.ps1」" -ForegroundColor Yellow
}
if ($missing -gt 0) {
  Write-Host ("  警告：data.js 指向了 {0} 张不存在的图片，页面上会退化成色块" -f $missing) -ForegroundColor Yellow
}

# ---- 打包 ----
# 不用 Compress-Archive：它在 Windows 上会把路径写成 images\xxx.jpg（反斜杠），
# 有些托管平台解析不了这个分隔符。下面手工写 zip 条目，统一用正斜杠。
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$level = [System.IO.Compression.CompressionLevel]::Optimal
$fs = [System.IO.File]::Open($zipPath, [System.IO.FileMode]::Create)
$archive = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)

try {
  foreach ($f in $files) {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $f.FullName, $f.Name, $level) | Out-Null
  }
  if (Test-Path $imgDir) {
    foreach ($img in (Get-ChildItem $imgDir -File -ErrorAction SilentlyContinue)) {
      $entryName = 'images/' + $img.Name
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $img.FullName, $entryName, $level) | Out-Null
    }
  }
} finally {
  $archive.Dispose()
  $fs.Dispose()
}

# ---- 验收：index.html 必须在最外层 ----
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$names = $zip.Entries | ForEach-Object { $_.FullName }
$zip.Dispose()

$hasIndex = $names -contains 'index.html'
$totalKB = (Get-Item $zipPath).Length / 1KB

Write-Host "`n--- 结果 ---" -ForegroundColor Cyan
Write-Host ("压缩包：{0}" -f $zipName) -ForegroundColor Green
Write-Host ("条目 {0} 个，共 {1:N0} KB" -f $names.Count, $totalKB)

if ($hasIndex) {
  Write-Host "index.html 在压缩包最外层 ✓" -ForegroundColor Green
} else {
  Write-Host "!! index.html 不在最外层，上传后会 404" -ForegroundColor Red
}

Write-Host "`n压缩包内容（前 15 项）："
$names | Select-Object -First 15 | ForEach-Object { "  $_" }
if ($names.Count -gt 15) { Write-Host ("  …还有 {0} 项" -f ($names.Count - 15)) }

Write-Host "`n下一步：把这个 zip 拖进 Netlify / EdgeOne Pages。" -ForegroundColor Cyan
if (-not $NoPause) { Read-Host "按回车退出" }
