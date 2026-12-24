$ErrorActionPreference = 'Stop'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Установите Docker Desktop для Windows и откройте его один раз.'
}

# Windows PowerShell 5.1 treats native stderr as a terminating error with Stop.
$engine = & { $ErrorActionPreference = 'Continue'; docker info --format '{{.OSType}}' 2>$null }
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Запускаю Docker Desktop…'
    docker desktop start --timeout 60
    $engine = & { $ErrorActionPreference = 'Continue'; docker info --format '{{.OSType}}' 2>$null }
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker не отвечает. Откройте Docker Desktop и дождитесь запуска Linux-контейнеров.'
    }
}
if ($engine -ne 'linux') {
    throw 'В Docker Desktop переключитесь на Linux containers.'
}

$compose = @('compose', '--project-directory', $PSScriptRoot, '-f', (Join-Path $PSScriptRoot 'compose.yaml'))
docker @compose up --build -d --wait --wait-timeout 120
if ($LASTEXITCODE -ne 0) {
    docker @compose ps -a
    docker @compose logs --tail=30 db backend web
    throw 'Практикум не запустился. Состояние сервисов и журнал выведены выше.'
}
$address = docker @compose port web 80 | Select-Object -First 1
if ($LASTEXITCODE -ne 0 -or $address -notmatch ':(\d+)$') {
    throw 'Не удалось определить локальный порт практикума.'
}
$url = "http://localhost:$($Matches[1])"
$health = Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 10
if ($health.status -ne 'ok') {
    throw 'Практикум не подтвердил доступность базы.'
}
Write-Host "Практикум запущен: $url"
