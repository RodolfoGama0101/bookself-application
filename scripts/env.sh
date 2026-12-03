#!/usr/bin/env sh
set -eu

ACTION="${1:-help}"
SERVICE="${2:-}"

show_help() {
  cat <<'EOF'
Bookself - Controle do Ambiente de Testes Docker
Uso: ./scripts/env.sh <comando> [servico]

Comandos:
  up      Sobe Web (3000), API Go (8080) e Firebase Emulators (4000/8081/9099)
  down    Para e remove os containers mantendo os dados locais
  status  Mostra o status dos containers e testa os endpoints HTTP
  logs    Exibe os logs em tempo real (opcional: web, api, firebase-emulators)
  test    Executa os testes Go (-race) e JS/TS dentro de containers
  reset   Derruba tudo e apaga volumes (zera dados locais da API)
  help    Mostra esta ajuda
EOF
}

if [ "$ACTION" = "help" ]; then
  show_help
  exit 0
fi

if ! docker info >/dev/null 2>&1; then
  echo "[ERRO] O Docker daemon nao esta em execucao." >&2
  exit 1
fi

case "$ACTION" in
  up)
    docker compose up -d --build
    echo "Web: http://localhost:3000 | API: http://localhost:8080/health | Firebase UI: http://localhost:4000"
    ;;
  down)
    docker compose down
    ;;
  status)
    docker compose ps
    ;;
  logs)
    if [ -n "$SERVICE" ]; then
      docker compose logs -f --tail=100 "$SERVICE"
    else
      docker compose logs -f --tail=100
    fi
    ;;
  test)
    docker compose --profile test run --rm api-tests
    docker compose --profile test run --rm js-tests
    ;;
  reset)
    docker compose down -v --remove-orphans
    ;;
  *)
    show_help
    exit 1
    ;;
esac
