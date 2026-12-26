# ADR 0008 — Ambiente de desenvolvimento local em WSL2 + Docker

- **Status:** Aceito
- **Data:** 2026-12-25
- **Contexto:** `MEL-40` (`docs/improvements-roadmap.md`)

## Contexto

Anteriormente o desenvolvimento dependia de servidor homelab remoto ou exigia instalar múltiplas runtimes/emuladores diretamente no Windows, causando divergências de ambiente e conflitos em portas comuns (`3000`, `4000`, `8080`).

## Decisão

1. Padronizar o ambiente de desenvolvimento local em **Docker Engine nativo dentro do WSL Ubuntu** (`docker-compose.dev.yml`), dispensando Docker Desktop e servidor remoto.
2. Alocar portas dedicadas na faixa `47xxx` no host:
   - Web (Next.js HMR): `localhost:47300`
   - API Go (Air): `localhost:47080`
   - Firebase UI: `localhost:47400`
   - Firestore Emulator: `localhost:47081`
   - Auth Emulator: `localhost:47099`
3. Fornecer CLI unificada (`.\bookself` / `scripts/env.ps1` no Windows e `./scripts/env.sh` no WSL/Linux/macOS) para `up`, `dev`, `watch`, `status`, `logs`, `down`, `reset` e `test`.
4. Impor terminações `LF` via `.gitattributes` para evitar falhas de scripts shell no WSL.

## Consequências

- **Positivas:** paridade fiel com Linux/Cloud Run, zero conflito de portas locais, onboarding rápido e volume persistente para emuladores.
- **Trade-off:** requer WSL Ubuntu com o daemon Docker iniciado no host Windows.
