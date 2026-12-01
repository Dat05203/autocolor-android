# Lấy mã nguồn LibRaw (để đọc RAW giống bản Windows). Chạy một lần trước khi build.
param([string]$Tag = '0.21.2')
$dest = Join-Path $PSScriptRoot '..\third_party\LibRaw'
if (Test-Path (Join-Path $dest 'libraw\libraw.h')) { Write-Host "Da co LibRaw: $dest"; exit 0 }
git clone --depth 1 --branch $Tag https://github.com/LibRaw/LibRaw.git $dest
if ($LASTEXITCODE -ne 0) { throw "git clone LibRaw $Tag that bai" }
