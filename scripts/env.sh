#!/usr/bin/env sh
set -eu

ACTION="${1:-help}"
SERVICE="${2:-}"
COMPOSE_FILE="docker-compose.dev.yml"

if [ "${BOOKSELF_LOCAL:-0}" = "1" ]; then
  unset DOCKER_HOST || true
  TARGET_HOST="${BOOKSELF_HOST:-localhost}"
  WEB_PORT="${BOOKSELF_WEB_PORT:-3000}"
  TARGET_LABEL="Docker local"
else
  export DOCKER_HOST="${BOOKSELF_DOCKER_HOST:-ssh://dell-server}"
  TARGET_HOST="${BOOKSELF_HOST:-192.168.18.110}"
  WEB_PORT="${BOOKSELF_WEB_PORT:-3001}"
  TARGET_LABEL="Homelab ($DOCKER_HOST)"
fi

export BOOKSELF_HOST="$TARGET_HOST"
export BOOKSELF_WEB_PORT="$WEB_PORT"
export BOOKSELF_API_PORT="${BOOKSELF_API_PORT:-8080}"
export BOOKSELF_FIREBASE_UI_PORT="${BOOKSELF_FIREBASE_UI_PORT:-4000}"
export BOOKSELF_FIRESTORE_PORT="${BOOKSELF_FIRESTORE_PORT:-8081}"
export BOOKSELF_FIREBASE_AUTH_PORT="${BOOKSELF_FIREBASE_AUTH_PORT:-9099}"

show_help() {
  cat <<EOF
Bookself - Ambiente Docker com Hot Reload ($TARGET_LABEL)
Uso: ./scripts/env.sh <comando> [servico]

Comandos:
  dev     Sobe a stack com hot reload e ativa o watch automatico
  up      Sobe Web ($WEB_PORT), API Go ($BOOKSELF_API_PORT) e Firebase Emulators ($BOOKSELF_FIREBASE_UI_PORT/$BOOKSELF_FIRESTORE_PORT/$BOOKSELF_FIREBASE_AUTH_PORT)
  watch   Sincroniza alteracoes locais nos containers sem reiniciar (Air + Next.js HMR)
  down    Para e remove os containers mantendo os dados nos volumes
  status  Mostra o status dos containers e testa os endpoints HTTP
  logs    Exibe os logs em tempo real (opcional: web, api, firebase-emulators)
  test    Executa os testes Go (-race) e JS/TS via Docker local
  reset   Derruba tudo e apaga volumes (zera dados locais)
  help    Mostra esta ajuda

Variaveis:
  BOOKSELF_LOCAL=1        Usa Docker local em vez de ssh://dell-server
  BOOKSELF_DOCKER_HOST    Override do DOCKER_HOST (padrao: ssh://dell-server)
  BOOKSELF_HOST           IP/host usado nas URLs (padrao: 192.168.18.110)
  BOOKSELF_WEB_PORT       Porta externa da Web (padrao: 3001 no homelab, 3000 local)
EOF
}

if [ "$ACTION" = "help" ]; then
  show_help
  exit 0
fi

if [ "$ACTION" != "test" ] && ! docker info >/dev/null 2>&1; then
  echo "[ERRO] Nao foi possivel conectar ao Docker em $TARGET_LABEL." >&2
  exit 1
fi

print_urls() {
  echo "Web (HMR): http://${TARGET_HOST}:${WEB_PORT} | API (Air): http://${TARGET_HOST}:${BOOKSELF_API_PORT}/health | Firebase UI: http://${TARGET_HOST}:${BOOKSELF_FIREBASE_UI_PORT}"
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
    ;;
  logs)
    if [ -n "$SERVICE" ]; then
      docker compose -f "$COMPOSE_FILE" logs -f --tail=100 "$SERVICE"
    else
      docker compose -f "$COMPOSE_FILE" logs -f --tail=100
    fi
    ;;
  test)
    unset DOCKER_HOST || true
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
