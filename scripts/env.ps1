param(
    [Parameter(Position = 0)]
    [ValidateSet("up", "down", "status", "logs", "test", "reset", "help")]
    [string]$Action = "help",

    [Parameter(Position = 1)]
    [string]$Service = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")

function Show-Help {
    Write-Host ""
    Write-Host "Bookself - Controle do Ambiente de Testes Docker" -ForegroundColor Cyan
    Write-Host "Uso: .\bookself <comando> [servico]"
    Write-Host ""
    Write-Host "Comandos:"
    Write-Host "  up      Sobe Web (3000), API Go (8080) e Firebase Emulators (4000/8081/9099)"
    Write-Host "  down    Para e remove os containers mantendo os dados locais"
    Write-Host "  status  Mostra o status dos containers e testa os endpoints HTTP"
    Write-Host "  logs    Exibe os logs em tempo real (opcional: web, api, firebase-emulators)"
    Write-Host "  test    Executa os testes Go (-race) e JS/TS dentro de containers"
    Write-Host "  reset   Derruba tudo e apaga volumes (zera dados locais da API)"
    Write-Host "  help    Mostra esta ajuda"
    Write-Host ""
}

function Assert-DockerRunning {
    $prevPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $null = & docker info --format "{{.ServerVersion}}" 2>&1
        $dockerExit = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPreference
    }

    if ($dockerExit -ne 0) {
        Write-Host ""
        Write-Host "[ERRO] O Docker daemon nao esta em execucao." -ForegroundColor Red
        Write-Host "Abra o Docker Desktop, aguarde inicializar e tente novamente." -ForegroundColor Yellow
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

if ($Action -eq "help") {
    Show-Help
    exit 0
}

Assert-DockerRunning

Push-Location $RepoRoot
try {
    switch ($Action) {
        "up" {
            Write-Host "Iniciando ambiente Docker Bookself..." -ForegroundColor Cyan
            docker compose up -d --build
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            Write-Host ""
            Write-Host "Ambiente iniciado:" -ForegroundColor Green
            Write-Host "  Web App:          http://localhost:3000"
            Write-Host "  API Go Health:    http://localhost:8080/health"
            Write-Host "  Firebase UI:      http://localhost:4000"
            Write-Host ""
            Write-Host "Use '.\bookself status' para conferir a saude dos servicos." -ForegroundColor DarkGray
        }
        "down" {
            Write-Host "Desligando ambiente Docker Bookself..." -ForegroundColor Yellow
            docker compose down
            exit $LASTEXITCODE
        }
        "status" {
            Write-Host "Containers:" -ForegroundColor Cyan
            docker compose ps
            Write-Host ""
            Write-Host "Endpoints:" -ForegroundColor Cyan
            Test-HttpEndpoint -Label "Web (Next.js)" -Url "http://localhost:3000"
            Test-HttpEndpoint -Label "API Go (/health)" -Url "http://localhost:8080/health"
            Test-HttpEndpoint -Label "Firebase UI" -Url "http://localhost:4000"
            Write-Host ""
        }
        "logs" {
            if ($Service) {
                docker compose logs -f --tail=100 $Service
            } else {
                docker compose logs -f --tail=100
            }
            exit $LASTEXITCODE
        }
        "test" {
            Write-Host "Executando testes Go (go vet + go test -race) via Docker..." -ForegroundColor Cyan
            docker compose --profile test run --rm api-tests
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

            Write-Host "Executando testes JS/TS (@bookself/shared e @bookself/api-client) via Docker..." -ForegroundColor Cyan
            docker compose --profile test run --rm js-tests
            exit $LASTEXITCODE
        }
        "reset" {
            Write-Host "Removendo containers e volumes de dados..." -ForegroundColor Red
            docker compose down -v --remove-orphans
            exit $LASTEXITCODE
        }
    }
} finally {
    Pop-Location
}
