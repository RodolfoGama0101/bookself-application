param(
    [Parameter(Position = 0)]
    [ValidateSet("dev", "up", "watch", "down", "status", "logs", "test", "reset", "help")]
    [string]$Action = "help",

    [Parameter(Position = 1)]
    [string]$Service = "",

    [switch]$Desktop
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

# Carrega chaves opcionais de apps/api/.env sem imprimir valores
function Import-OptionalApiEnv {
    $apiEnvPath = Join-Path $RepoRoot "apps\api\.env"
    if (-not (Test-Path $apiEnvPath)) { return }
    $allowedKeys = @("GOOGLE_BOOKS_API_KEY", "TMDB_API_KEY")
    foreach ($line in Get-Content $apiEnvPath) {
        if ($line -match '^\s*([A-Z_]+)=(.*)$') {
            $key = $matches[1]
            $val = $matches[2].Trim()
            if ($allowedKeys -contains $key -and -not [string]::IsNullOrEmpty($val)) {
                $existing = [Environment]::GetEnvironmentVariable($key, "Process")
                if ([string]::IsNullOrEmpty($existing)) {
                    [Environment]::SetEnvironmentVariable($key, $val, "Process")
                }
            }
        }
    }
}

$WslDistro = if ($env:BOOKSELF_WSL_DISTRO) { $env:BOOKSELF_WSL_DISTRO } else { "Ubuntu" }
$TargetHost = if ($env:BOOKSELF_HOST) { $env:BOOKSELF_HOST } else { "localhost" }
$WebPort = if ($env:BOOKSELF_WEB_PORT) { $env:BOOKSELF_WEB_PORT } else { "47300" }
$ApiPort = if ($env:BOOKSELF_API_PORT) { $env:BOOKSELF_API_PORT } else { "47080" }
$FirebaseUiPort = if ($env:BOOKSELF_FIREBASE_UI_PORT) { $env:BOOKSELF_FIREBASE_UI_PORT } else { "47400" }
$FirestorePort = if ($env:BOOKSELF_FIRESTORE_PORT) { $env:BOOKSELF_FIRESTORE_PORT } else { "47081" }
$FirebaseAuthPort = if ($env:BOOKSELF_FIREBASE_AUTH_PORT) { $env:BOOKSELF_FIREBASE_AUTH_PORT } else { "47099" }

$ComposeFile = "docker-compose.dev.yml"
$TargetLabel = if ($Desktop) { "Docker Desktop (Windows)" } else { "WSL $WslDistro" }

function ConvertTo-WslPath {
    param([string]$WindowsPath)
    if ($WindowsPath -match '^([A-Za-z]):\\(.*)$') {
        $drive = $matches[1].ToLower()
        $rest = $matches[2] -replace '\\', '/'
        return "/mnt/$drive/$rest"
    }
    throw "Nao foi possivel converter o caminho '$WindowsPath' para formato WSL."
}

$WslRepoRoot = ConvertTo-WslPath -WindowsPath $RepoRoot

function Apply-TargetEnv {
    Remove-Item Env:DOCKER_HOST -ErrorAction SilentlyContinue
    $env:BOOKSELF_HOST = $TargetHost
    $env:BOOKSELF_WEB_PORT = $WebPort
    $env:BOOKSELF_API_PORT = $ApiPort
    $env:BOOKSELF_FIREBASE_UI_PORT = $FirebaseUiPort
    $env:BOOKSELF_FIRESTORE_PORT = $FirestorePort
    $env:BOOKSELF_FIREBASE_AUTH_PORT = $FirebaseAuthPort

    $forwardedKeys = @(
        "BOOKSELF_HOST",
        "BOOKSELF_WEB_PORT",
        "BOOKSELF_API_PORT",
        "BOOKSELF_FIREBASE_UI_PORT",
        "BOOKSELF_FIRESTORE_PORT",
        "BOOKSELF_FIREBASE_AUTH_PORT",
        "GOOGLE_BOOKS_API_KEY",
        "TMDB_API_KEY"
    )
    $existingWslEnv = if ($env:WSLENV) { $env:WSLENV -split ':' } else { @() }
    $mergedWslEnv = ($existingWslEnv + $forwardedKeys) | Where-Object { $_ } | Select-Object -Unique
    $env:WSLENV = ($mergedWslEnv -join ':')
}

function Invoke-DockerCommand {
    param([string[]]$Arguments)
    if ($Desktop) {
        & docker @Arguments
    } else {
        & wsl -d $WslDistro --cd $WslRepoRoot -- docker @Arguments
    }
}

function Show-Help {
    Write-Host ""
    Write-Host "Bookself - Ambiente Docker com Hot Reload ($TargetLabel)" -ForegroundColor Cyan
    Write-Host "Uso: .\bookself <comando> [servico] [-Desktop]"
    Write-Host ""
    Write-Host "Comandos:"
    Write-Host "  dev     Sobe a stack com hot reload e ativa o watch automatico (recomendado)"
    Write-Host "  up      Sobe Web ($WebPort), API Go ($ApiPort) e Firebase Emulators ($FirebaseUiPort/$FirestorePort/$FirebaseAuthPort)"
    Write-Host "  watch   Sincroniza alteracoes locais nos containers sem reiniciar (Air + Next.js HMR)"
    Write-Host "  down    Para e remove os containers mantendo os dados nos volumes"
    Write-Host "  status  Mostra o status dos containers e testa os endpoints HTTP"
    Write-Host "  logs    Exibe os logs em tempo real (opcional: web, api, firebase-emulators)"
    Write-Host "  test    Executa os testes Go (-race) e JS/TS em containers Docker"
    Write-Host "  reset   Derruba tudo e apaga volumes (zera dados da API e dos Emulators)"
    Write-Host "  help    Mostra esta ajuda"
    Write-Host ""
    Write-Host "URLs padrao:"
    Write-Host "  Web App (HMR):    http://${TargetHost}:${WebPort}"
    Write-Host "  API Go (Air):     http://${TargetHost}:${ApiPort}/health"
    Write-Host "  Firebase UI:      http://${TargetHost}:${FirebaseUiPort}"
    Write-Host "  Firestore Emu:    ${TargetHost}:${FirestorePort}"
    Write-Host "  Auth Emu:         http://${TargetHost}:${FirebaseAuthPort}"
    Write-Host ""
    Write-Host "Flags e variaveis:"
    Write-Host "  -Desktop                Usa o Docker Desktop no Windows em vez do WSL $WslDistro"
    Write-Host "  BOOKSELF_WSL_DISTRO     Distro WSL alvo (padrao: Ubuntu)"
    Write-Host "  BOOKSELF_HOST           Host usado nas URLs (padrao: localhost)"
    Write-Host "  BOOKSELF_WEB_PORT       Porta externa da Web (padrao: 47300)"
    Write-Host "  BOOKSELF_API_PORT       Porta externa da API Go (padrao: 47080)"
    Write-Host ""
}

function Assert-DockerRunning {
    $prevPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        if ($Desktop) {
            $null = & docker info --format "{{.ServerVersion}}" 2>&1
        } else {
            $null = & wsl -d $WslDistro -- docker info --format "{{.ServerVersion}}" 2>&1
        }
        $dockerExit = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPreference
    }

    if ($dockerExit -ne 0) {
        Write-Host ""
        if ($Desktop) {
            Write-Host "[ERRO] O Docker Desktop nao esta em execucao." -ForegroundColor Red
            Write-Host "Abra o Docker Desktop, aguarde inicializar e tente novamente." -ForegroundColor Yellow
        } else {
            Write-Host "[ERRO] Nao foi possivel conectar ao Docker dentro do WSL $WslDistro." -ForegroundColor Red
            Write-Host "Tente iniciar o servico com:" -ForegroundColor Yellow
            Write-Host "  wsl -d $WslDistro -u root -- systemctl start docker" -ForegroundColor White
            Write-Host "Ou use '-Desktop' para rodar no Docker Desktop do Windows." -ForegroundColor DarkGray
        }
        exit 1
    }
}

function Test-HttpEndpoint {
    param(
        [string]$Label,
        [string]$Url
    )
    try {
        $resp = Invoke-WebRequest -Uri $Url -TimeoutSec 3 -UseBasicParsing
        Write-Host ("  [ONLINE]  {0,-20} {1} (HTTP {2})" -f $Label, $Url, $resp.StatusCode) -ForegroundColor Green
    } catch {
        Write-Host ("  [OFFLINE] {0,-20} {1}" -f $Label, $Url) -ForegroundColor DarkGray
    }
}

function Write-Urls {
    Write-Host ""
    Write-Host "Ambiente ativo em ${TargetLabel}:" -ForegroundColor Green
    Write-Host "  Web App (HMR):    http://${TargetHost}:${WebPort}"
    Write-Host "  API Go (Air):     http://${TargetHost}:${ApiPort}/health"
    Write-Host "  Firebase UI:      http://${TargetHost}:${FirebaseUiPort}"
    Write-Host "  Firestore Emu:    ${TargetHost}:${FirestorePort}"
    Write-Host "  Auth Emu:         http://${TargetHost}:${FirebaseAuthPort}"
    Write-Host ""
}

if ($Action -eq "help") {
    Show-Help
    exit 0
}

Import-OptionalApiEnv
Apply-TargetEnv

Push-Location $RepoRoot
try {
    switch ($Action) {
        "dev" {
            Assert-DockerRunning
            Write-Host "Iniciando Bookself com HOT RELOAD em $TargetLabel..." -ForegroundColor Cyan
            Invoke-DockerCommand @("compose", "-f", $ComposeFile, "up", "-d", "--build")
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            Write-Urls
            Write-Host "Iniciando watch de arquivos (Ctrl+C para parar o watch; containers continuam rodando)..." -ForegroundColor Cyan
            Invoke-DockerCommand @("compose", "-f", $ComposeFile, "watch", "--no-up")
            exit $LASTEXITCODE
        }
        "up" {
            Assert-DockerRunning
            Write-Host "Iniciando Bookself (dev/hot-reload) em $TargetLabel..." -ForegroundColor Cyan
            Invoke-DockerCommand @("compose", "-f", $ComposeFile, "up", "-d", "--build")
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            Write-Urls
            Write-Host "Para sincronizar alteracoes em tempo real sem reiniciar containers, rode: .\bookself watch" -ForegroundColor DarkGray
            Write-Host "Use '.\bookself status' para conferir a saude dos servicos." -ForegroundColor DarkGray
        }
        "watch" {
            Assert-DockerRunning
            Write-Host "Observando alteracoes locais e sincronizando com $TargetLabel..." -ForegroundColor Cyan
            Write-Urls
            Invoke-DockerCommand @("compose", "-f", $ComposeFile, "watch", "--no-up")
            exit $LASTEXITCODE
        }
        "down" {
            Assert-DockerRunning
            Write-Host "Desligando ambiente Bookself em $TargetLabel..." -ForegroundColor Yellow
            Invoke-DockerCommand @("compose", "-f", $ComposeFile, "down")
            exit $LASTEXITCODE
        }
        "status" {
            Assert-DockerRunning
            Write-Host "Containers em ${TargetLabel}:" -ForegroundColor Cyan
            Invoke-DockerCommand @("compose", "-f", $ComposeFile, "ps")
            Write-Host ""
            Write-Host "Endpoints:" -ForegroundColor Cyan
            Test-HttpEndpoint -Label "Web (Next.js)" -Url "http://${TargetHost}:${WebPort}"
            Test-HttpEndpoint -Label "API Go (/health)" -Url "http://${TargetHost}:${ApiPort}/health"
            Test-HttpEndpoint -Label "Firebase UI" -Url "http://${TargetHost}:${FirebaseUiPort}"
            Write-Host ""
        }
        "logs" {
            Assert-DockerRunning
            if ($Service) {
                Invoke-DockerCommand @("compose", "-f", $ComposeFile, "logs", "-f", "--tail=100", $Service)
            } else {
                Invoke-DockerCommand @("compose", "-f", $ComposeFile, "logs", "-f", "--tail=100")
            }
            exit $LASTEXITCODE
        }
        "test" {
            Assert-DockerRunning
            Write-Host "Executando testes Go (go vet + go test -race) em $TargetLabel..." -ForegroundColor Cyan
            Invoke-DockerCommand @("compose", "--profile", "test", "run", "--rm", "api-tests")
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

            Write-Host "Executando testes JS/TS em $TargetLabel..." -ForegroundColor Cyan
            Invoke-DockerCommand @("compose", "--profile", "test", "run", "--rm", "js-tests")
            exit $LASTEXITCODE
        }
        "reset" {
            Assert-DockerRunning
            Write-Host "Removendo containers e volumes de dados em $TargetLabel..." -ForegroundColor Red
            Invoke-DockerCommand @("compose", "-f", $ComposeFile, "down", "-v", "--remove-orphans")
            exit $LASTEXITCODE
        }
    }
} finally {
    Pop-Location
}
