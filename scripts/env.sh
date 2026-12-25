#!/usr/bin/env sh
set -eu

ACTION="${1:-help}"
SERVICE="${2:-}"
COMPOSE_FILE="docker-compose.dev.yml"
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

# Carrega chaves opcionais de apps/api/.env sem imprimir valores
if [ -f "$REPO_ROOT/apps/api/.env" ]; then
  while IFS='=' read -r key val; do
    case "$key" in
      GOOGLE_BOOKS_API_KEY|TMDB_API_KEY)
        val="$(printf '%s' "$val" | tr -d '\r')"
        if [ -n "$val" ]; then
          eval "current=\${$key:-}"
          if [ -z "$current" ]; then
            export "$key=$val"
          fi
        fi
        ;;
    esac
  done < "$REPO_ROOT/apps/api/.env"
fi

TARGET_HOST="${BOOKSELF_HOST:-localhost}"
WEB_PORT="${BOOKSELF_WEB_PORT:-47300}"

export BOOKSELF_HOST="$TARGET_HOST"
export BOOKSELF_WEB_PORT="$WEB_PORT"
export BOOKSELF_API_PORT="${BOOKSELF_API_PORT:-47080}"
export BOOKSELF_FIREBASE_UI_PORT="${BOOKSELF_FIREBASE_UI_PORT:-47400}"
export BOOKSELF_FIRESTORE_PORT="${BOOKSELF_FIRESTORE_PORT:-47081}"
export BOOKSELF_FIREBASE_AUTH_PORT="${BOOKSELF_FIREBASE_AUTH_PORT:-47099}"

show_help() {
  cat <<EOF
Bookself - Ambiente Docker com Hot Reload (Docker local / WSL Ubuntu)
Uso: ./scripts/env.sh <comando> [servico]

Comandos:
  dev     Sobe a stack com hot reload e ativa o watch automatico (recomendado)
  up      Sobe Web ($WEB_PORT), API Go ($BOOKSELF_API_PORT) e Firebase Emulators ($BOOKSELF_FIREBASE_UI_PORT/$BOOKSELF_FIRESTORE_PORT/$BOOKSELF_FIREBASE_AUTH_PORT)
  watch   Sincroniza alteracoes locais nos containers sem reiniciar (Air + Next.js HMR)
  down    Para e remove os containers mantendo os dados nos volumes
  status  Mostra o status dos containers e testa os endpoints HTTP
  logs    Exibe os logs em tempo real (opcional: web, api, firebase-emulators)
  test    Executa os testes Go (-race) e JS/TS via Docker
  reset   Derruba tudo e apaga volumes (zera dados locais)
  help    Mostra esta ajuda

URLs padrao:
  Web App (HMR):  http://${TARGET_HOST}:${WEB_PORT}
  API Go (Air):   http://${TARGET_HOST}:${BOOKSELF_API_PORT}/health
  Firebase UI:    http://${TARGET_HOST}:${BOOKSELF_FIREBASE_UI_PORT}
  Firestore Emu:  ${TARGET_HOST}:${BOOKSELF_FIRESTORE_PORT}
  Auth Emu:       http://${TARGET_HOST}:${BOOKSELF_FIREBASE_AUTH_PORT}

Variaveis:
  BOOKSELF_HOST               Host usado nas URLs (padrao: localhost)
  BOOKSELF_WEB_PORT           Porta externa da Web (padrao: 47300)
  BOOKSELF_API_PORT           Porta externa da API Go (padrao: 47080)
EOF
}

if [ "$ACTION" = "help" ]; then
  show_help
  exit 0
fi

cd "$REPO_ROOT"

if ! docker info >/dev/null 2>&1; then
  echo "[ERRO] Nao foi possivel conectar ao daemon Docker local." >&2
  echo "No WSL Ubuntu, tente: sudo systemctl start docker" >&2
  exit 1
fi

print_urls() {
  echo ""
  echo "Ambiente ativo:"
  echo "  Web App (HMR):  http://${TARGET_HOST}:${WEB_PORT}"
  echo "  API Go (Air):   http://${TARGET_HOST}:${BOOKSELF_API_PORT}/health"
  echo "  Firebase UI:    http://${TARGET_HOST}:${BOOKSELF_FIREBASE_UI_PORT}"
  echo "  Firestore Emu:  ${TARGET_HOST}:${BOOKSELF_FIRESTORE_PORT}"
  echo "  Auth Emu:       http://${TARGET_HOST}:${BOOKSELF_FIREBASE_AUTH_PORT}"
  echo ""
}

check_endpoint() {
  label="$1"
  url="$2"
  if command -v curl >/dev/null 2>&1; then
    if code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$url")"; then
      case "$code" in
        2*|3*)
          printf "  [ONLINE]  %-20s %s (HTTP %s)\n" "$label" "$url" "$code"
          ;;
        *)
          printf "  [OFFLINE] %-20s %s (HTTP %s)\n" "$label" "$url" "$code"
          ;;
      esac
    else
      printf "  [OFFLINE] %-20s %s\n" "$label" "$url"
    fi
  fi
}

case "$ACTION" in
  dev)
    docker compose -f "$COMPOSE_FILE" up -d --build
    print_urls
    docker compose -f "$COMPOSE_FILE" watch --no-up
    ;;
  up)
    docker compose -f "$COMPOSE_FILE" up -d --build
    print_urls
    ;;
  watch)
    print_urls
    docker compose -f "$COMPOSE_FILE" watch --no-up
    ;;
  down)
    docker compose -f "$COMPOSE_FILE" down
    ;;
  status)
    docker compose -f "$COMPOSE_FILE" ps
    if command -v curl >/dev/null 2>&1; then
      echo ""
      echo "Endpoints:"
      check_endpoint "Web (Next.js)" "http://${TARGET_HOST}:${WEB_PORT}"
      check_endpoint "API Go (/health)" "http://${TARGET_HOST}:${BOOKSELF_API_PORT}/health"
      check_endpoint "Firebase UI" "http://${TARGET_HOST}:${BOOKSELF_FIREBASE_UI_PORT}"
      echo ""
    fi
    ;;
  logs)
    if [ -n "$SERVICE" ]; then
      docker compose -f "$COMPOSE_FILE" logs -f --tail=100 "$SERVICE"
    else
      docker compose -f "$COMPOSE_FILE" logs -f --tail=100
    fi
    ;;
  test)
    docker compose --profile test run --rm api-tests
    docker compose --profile test run --rm js-tests
    ;;
  reset)
    docker compose -f "$COMPOSE_FILE" down -v --remove-orphans
    ;;
  *)
    show_help
    exit 1
    ;;
esac
