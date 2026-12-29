# Bookself

**Gestão pessoal de livros, leitura bíblica, filmes e séries — com foco em custo zero de operação.**

Monorepo multiplataforma (**Web PWA** e **Mobile nativo**) com backend único em **Go**, arquitetura **API-First (OpenAPI 3.1)** e otimização rigorosa para o **Always Free do Google Cloud e Firebase** (Cloud Run, Cloud Firestore, Firebase Authentication e Firebase Hosting).

[![CI](https://github.com/RodolfoGama0101/bookself-application/actions/workflows/ci.yml/badge.svg)](https://github.com/RodolfoGama0101/bookself-application/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-18181B.svg)](./LICENSE)
[![Go 1.26+](https://img.shields.io/badge/Go-1.26%2B-00ADD8?logo=go&logoColor=white)](./apps/api/go.mod)
[![Next.js 15](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)](./apps/web/package.json)
[![Expo 53](https://img.shields.io/badge/Expo-53-000020?logo=expo&logoColor=white)](./apps/mobile/package.json)
[![OpenAPI 3.1](https://img.shields.io/badge/OpenAPI-3.1-6BA539?logo=openapiinitiative&logoColor=white)](./apps/api/openapi/openapi.yaml)

[Funcionalidades](#funcionalidades) · [Arquitetura](#arquitetura) · [Stack e estrutura](#stack-e-estrutura-do-monorepo) · [Como rodar](#como-rodar-localmente) · [Qualidade e testes](#qualidade-testes-e-contrato-api-first) · [CI e segurança](#cicd-segurança-e-privacidade) · [Documentação](#documentação)

---

## Funcionalidades

| Área                        | O que oferece                                                                                                                                                             |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Livros**                  | Biblioteca pessoal com progresso por página, status, avaliações, notas, citações, importação CSV/JSON e busca integrada (Google Books / Open Library).                    |
| **Leitura da Bíblia**       | Planos nos 66 livros da Bíblia com acompanhamento por capítulo, notas, histórico de atividade e carregamento de todo o progresso em **1 leitura** no Firestore.           |
| **Filmes e séries**         | Catálogo pessoal polimórfico e busca ao vivo com coalescing, cache em memória e fallback automático (TMDB em `pt-BR`, Cinemeta, IMDb, iTunes e TVMaze).                   |
| **Coleções e vitrines**     | Estantes temáticas agnósticas ao tipo de mídia, com opção de compartilhamento por link público (`/vitrine`).                                                              |
| **Conquistas**              | Sistema gamificado com **28 conquistas** (Bronze, Prata, Ouro e Platina) em 4 categorias e **7 patentes de leitor**, de _Leitor Iniciante_ a _Lenda da Biblioteca_.       |
| **Alertas de leitura**      | Até **6 alertas** sincronizados por conta para Bíblia e livros, com templates, livro vinculado opcional, notificações no navegador/app e exportação de calendário `.ics`. |
| **Família**                 | Compartilhamento bilateral por código de convite com visão geral e consulta à biblioteca de membros vinculados.                                                           |
| **Rankings**                | Rankings anuais e históricos por tipo de mídia armazenados em documento único com promoção de títulos para a lista _all-time_.                                            |
| **Conta e LGPD**            | Autenticação via Firebase Auth, exportação completa em JSON (`GET /v1/me/export`), exclusão definitiva de conta (`DELETE /v1/me`) e cache offline isolado por UID.        |
| **Design System acessível** | Identidade **Papel Neutro + Tinta & Verde-Musgo** e 5 paletas curadas (`papel`, `indigo`, `sage`, `amber`, `plum`) em Claro e Escuro, validadas em **WCAG 2.2 AA**.       |

---

## Arquitetura

O **Bookself** centraliza regras de negócio, autenticação e acesso a dados na **API Go** — os clientes Web e Mobile **nunca** acessam o Firestore diretamente (`allow read, write: if false`).

```mermaid
flowchart LR
    Web["apps/web\nNext.js 15 (static export + PWA)\nTailwind + shadcn/ui"] -->|HTTPS + ID Token| API["apps/api\nGo 1.26+ (Cloud Run)"]
    Mobile["apps/mobile\nExpo 53 + StyleSheet"] -->|HTTPS + ID Token| API
    Web -.->|Login / JWT| Auth["Firebase Auth"]
    Mobile -.->|Login / JWT| Auth
    API -->|Valida JWT| Auth
    API -->|Admin SDK| Firestore["Cloud Firestore\nAlways Free"]
```

### Destaques para operar no Always Free

- **Dashboard em 1 read**: `GET /v1/dashboard/summary` lê o agregado `users/{uid}/stats/summary` (atualizado pela API Go) sem carregar coleções inteiras na abertura do app.
- **Plano Bíblico em 1 read**: `users/{uid}/biblePlans/{planId}` armazena o mapa `completedChapters` em um único documento.
- **Paginação por cursor obrigatória**: listagens usam `startAfter` e `limit` explícito (padrão `20`, máximo `50`).
- **Imagem Go enxuta**: build multi-stage gerando binário estático (`CGO_ENABLED=0`) sobre `distroless/static-debian12:nonroot`, com scale-to-zero no Cloud Run.
- **API-First**: `apps/api/openapi/openapi.yaml` (v0.15.0) é a fonte da verdade para geração automática do cliente TypeScript em `packages/api-client`.

Mais detalhes em [docs/architecture.md](./docs/architecture.md) e [docs/data-model.md](./docs/data-model.md).

---

## Stack e estrutura do monorepo

| Camada            | Tecnologia                                                                       | Hospedagem / Runtime                  |
| :---------------- | :------------------------------------------------------------------------------- | :------------------------------------ |
| **Backend API**   | Go 1.26+, monólito modular, OpenAPI 3.1, `log/slog` JSON                         | Google Cloud Run (Always Free)        |
| **Dados e Auth**  | Cloud Firestore (Native Mode) + Firebase Authentication                          | Google Cloud / Firebase (Always Free) |
| **Web Frontend**  | Next.js 15 (App Router, static export, PWA), Tailwind CSS, shadcn/ui, Radix UI   | Firebase Hosting (Free Tier)          |
| **Mobile Nativo** | React Native 0.79, Expo 53, Expo Router, `StyleSheet.create` (`useThemedStyles`) | Expo EAS (Free Tier)                  |
| **Tooling**       | pnpm 10, Turborepo, TypeScript 5.8 (`strict`), ESLint 10, Prettier, Lefthook     | Node.js 22+                           |

```text
bookself-application/
├── apps/
│   ├── api/                  # Backend Go (cmd/server, internal/{bible,books,catalog,collections,family,platform,rankings,users}, openapi/)
│   ├── web/                  # Frontend Next.js 15 (exportação estática + PWA) + shadcn/ui
│   └── mobile/               # App React Native (Expo 53 + Expo Router)
├── packages/
│   ├── api-client/           # Cliente e tipos TypeScript gerados a partir do OpenAPI
│   ├── shared/               # Schemas Zod v4, 66 livros da Bíblia, conquistas, alertas, tokens de design e helpers puros
│   └── config/               # TSConfig base e presets compartilhados
├── infra/
│   └── firebase/             # Configuração dos emuladores, firestore.rules e firestore.indexes.json
├── scripts/                  # Scripts de ambiente (env.ps1/env.sh), build hosting e smoke tests
└── docs/                     # Arquitetura, modelo de dados, design system, CI/segurança, deploy e ADRs
```

---

## Como rodar localmente

### Pré-requisitos

| Ferramenta                  | Versão mínima | Uso                                                       |
| :-------------------------- | :------------ | :-------------------------------------------------------- |
| Node.js                     | 22+           | Tooling do monorepo, Web, Mobile e testes JS/TS           |
| pnpm                        | 10+           | Gerenciador de pacotes (`corepack enable`)                |
| Go                          | 1.26+         | Execução direta e testes de `apps/api`                    |
| Docker (WSL Ubuntu)         | Atual         | Ambiente local completo com hot reload (recomendado)      |
| Firebase CLI                | Atual         | Emuladores locais de Auth e Firestore (sem Docker)        |
| Google Cloud CLI (`gcloud`) | Atual         | Provisionamento e deploy no Cloud Run / Artifact Registry |

### Opção 1 — Docker no WSL Ubuntu (recomendado)

A stack local roda via **Docker Engine nativo no WSL Ubuntu** (`docker-compose.dev.yml`) com hot reload e dados persistidos em volumes — sem precisar do Docker Desktop nem de servidor externo.

As portas do host ficam na faixa `47xxx` para evitar conflitos locais:

| Serviço                | URL local                       | Observação                                  |
| :--------------------- | :------------------------------ | :------------------------------------------ |
| **Web (Next.js HMR)**  | `http://localhost:47300`        | Frontend dev com Fast Refresh               |
| **API Go (Air)**       | `http://localhost:47080/health` | Backend Go com recompilação automática      |
| **Firebase UI**        | `http://localhost:47400`        | Interface visual dos emuladores             |
| **Firestore Emulator** | `localhost:47081`               | Dados persistidos no volume `firebase-data` |
| **Auth Emulator**      | `http://localhost:47099`        | Autenticação local (`AUTH_MODE=hybrid`)     |

**No Windows (PowerShell ou CMD):**

```powershell
.\bookself dev     # Sobe a stack e ativa docker compose watch (recomendado)
.\bookself up      # Sobe os containers em background
.\bookself watch   # Sincroniza alterações locais nos containers sem reiniciar
.\bookself status  # Exibe status dos containers e valida endpoints HTTP
.\bookself logs    # Acompanha logs (ex.: .\bookself logs api)
.\bookself down    # Para os containers preservando volumes
.\bookself reset   # Para tudo e remove volumes de dados
.\bookself test    # Executa go vet + go test -race e testes JS/TS em Docker
```

> Também disponível via `pnpm env:dev`, `pnpm env:up`, `pnpm env:watch`, `pnpm env:status`, `pnpm env:logs`, `pnpm env:test`, `pnpm env:down` e `pnpm env:reset`. No **WSL Ubuntu / Linux / macOS**, use `./scripts/env.sh <comando>`. Para usar o Docker Desktop no Windows, adicione `-Desktop` (ex.: `.\bookself dev -Desktop`).

<details>
<summary><strong>Solução rápida de problemas no WSL Ubuntu</strong></summary>

- **Daemon Docker parado:**
  ```powershell
  wsl -d Ubuntu -u root -- systemctl start docker
  ```
- **Erro de DNS no build Go (`lookup proxy.golang.org ... no such host`):**
  ```powershell
  '{"dns": ["1.1.1.1", "8.8.8.8"]}' | wsl -d Ubuntu -u root -- tee /etc/docker/daemon.json
  wsl -d Ubuntu -u root -- systemctl restart docker
  ```

</details>

### Opção 2 — Execução direta (sem Docker)

```bash
# 1. Instalar dependências
pnpm install

# 2. Subir Firebase Emulators (Auth + Firestore)
pnpm emulators

# 3. Subir a API Go (em outro terminal)
cd apps/api && STORAGE_BACKEND=file go run ./cmd/server

# 4. Subir Web (Next.js)
pnpm web:dev

# 5. Subir Mobile (Expo)
pnpm mobile:dev
```

### Variáveis de ambiente

Cada app possui um arquivo `.env.example` documentado (nunca commite arquivos `.env` reais):

- [`apps/api/.env.example`](./apps/api/.env.example) — `APP_ENV`, `AUTH_MODE`, `STORAGE_BACKEND`, `CORS_ALLOWED_ORIGINS`, limites de payload/rate limit e chaves opcionais `GOOGLE_BOOKS_API_KEY` e `TMDB_API_KEY` (para resultados em `pt-BR`).
- [`apps/web/.env.example`](./apps/web/.env.example) — `NEXT_PUBLIC_API_URL` e configuração do Firebase / emuladores.
- [`apps/mobile/.env.example`](./apps/mobile/.env.example) — `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_WEB_URL`, Firebase e IDs OAuth do Google.

> Em `APP_ENV=staging` ou `production`, a API Go valida no startup e recusa iniciar sem `AUTH_MODE=firebase`, `STORAGE_BACKEND=firestore`, `GCP_PROJECT_ID` não-local, `CORS_ALLOWED_ORIGINS` explícito em `https://` e emuladores vazios.

---

## Qualidade, testes e contrato API-First

```bash
# JS / TS
pnpm lint               # ESLint em todo o monorepo
pnpm format:check       # Checagem Prettier
pnpm typecheck          # TypeScript strict via Turborepo
pnpm test               # Testes unitários, tokens, contraste WCAG e auditorias a11y
pnpm web:build:hosting  # Exportação estática da Web para Firebase Hosting

# Contrato OpenAPI
pnpm api:generate       # Regenera packages/api-client a partir de apps/api/openapi/openapi.yaml

# Backend Go
cd apps/api
gofmt -l .
go vet ./...
go test -race ./...
```

Para executar as **regras do Firestore** e os testes de integração Go reais contra os emuladores:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8081 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  npx --yes firebase-tools@15.24.0 emulators:exec \
  --only auth,firestore --project bookself-local --config infra/firebase/firebase.json \
  "node scripts/firestore-rules-smoke.mjs && (cd apps/api && go test -p 1 -race -count=1 ./...)"
```

---

## CI/CD, segurança e privacidade

A branch `main` é protegida e exige Pull Request com **4 status checks obrigatórios** em [`.github/workflows/ci.yml`](./.github/workflows/ci.yml):

1. **Conventional Commits** — valida todos os commits do PR contra [`commitlint.config.mjs`](./commitlint.config.mjs).
2. **Lint, Format, Typecheck & Test (JS/TS)** — `eslint`, `prettier`, `tsc`, testes, `pnpm audit`, build hosting e verificação de drift do `api-client`.
3. **Go Vet & Test** — `gofmt`, `go vet`, `govulncheck`, smoke das regras do Firestore e `go test -p 1 -race` com emuladores.
4. **Web smoke with Firebase emulators** — testes E2E reais em Chromium (Playwright) via [`scripts/web-smoke.mjs`](./scripts/web-smoke.mjs).

Além disso, o repositório conta com **CodeQL**, **gitleaks**, **golangci-lint**, **Trivy** (no build da imagem de produção), **Dependabot** semanal e testes automatizados de **acessibilidade (WCAG 2.2 AA)** para Web e Mobile.

Para reportar vulnerabilidades, siga a política em [SECURITY.md](./SECURITY.md) (não abra issues públicas).

---

## Como contribuir

1. Crie uma branch a partir de `origin/main`: `<type>/<issue>-<descricao-kebab-case>` (ex.: `feat/42-book-filter` ou `docs/improve-readme`).
2. Faça commits atômicos seguindo **Conventional Commits** (validados automaticamente por `lefthook` + `commitlint`).
   - Tipos: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `ci`, `perf`, `build`, `style`.
   - Escopos permitidos: `api`, `web`, `mobile`, `shared`, `api-client`, `config`, `infra`, `docs`, `repo`.
3. Atualize o contrato OpenAPI (`apps/api/openapi/openapi.yaml` + `pnpm api:generate`) sempre que alterar rotas ou payloads.
4. Rode as checagens locais e abra um Pull Request para `main` referenciando a issue (`Closes #<n>`).

Leia o guia completo de engenharia em [AGENTS.md](./AGENTS.md).

---

## Documentação

### Guias e referências

- [AGENTS.md](./AGENTS.md) — Padrões de engenharia, regras de arquitetura, git flow e checklist de PR.
- [SECURITY.md](./SECURITY.md) — Política de reporte de vulnerabilidades e escopo de segurança.
- [Arquitetura](./docs/architecture.md) — Visão do sistema, catálogo ao vivo, estratégia Always Free e produção.
- [Modelo de dados](./docs/data-model.md) — Coleções, documentos agregados e regras do Cloud Firestore.
- [Design System](./docs/design-system.md) — Paleta Papel Neutro, 5 temas curados, tipografia e linguagem de movimento.
- [Acessibilidade](./docs/accessibility.md) — Padrões WCAG 2.2 AA, auditorias JSX/contraste e checklist manual.
- [CI, Smoke Tests e Segurança](./docs/ci-and-security.md) — Pipeline de CI, emuladores, logs sem PII e triagem de dependências.
- [Deploy no Google Cloud / Firebase / Expo](./docs/deployment-gcp.md) — Provisionamento gratuito e deploy contínuo.
- [Deploy e Backup do Firestore](./docs/deployment-firestore.md) — Publicação de regras/índices e estratégia de backup no Always Free.
- [Plano de redesenho](./docs/redesign-plan.md) — Diagnóstico histórico e reconstrução por tela.
- [Roadmap de melhorias](./docs/improvements-roadmap.md) — Auditoria técnica e backlog priorizado (`MEL-01` a `MEL-40`).

### Architecture Decision Records (ADRs)

- [0001 — Stack tecnológica e monorepo](./docs/adr/0001-tech-stack-and-monorepo.md)
- [0002 — Remoção do NativeWind e adoção de `StyleSheet.create` + `useThemedStyles` no Mobile](./docs/adr/0002-mobile-stylesheet-and-themed-styles.md)
- [0003 — Web estática no Firebase Hosting](./docs/adr/0003-static-web-firebase-hosting.md)
- [0004 — Design system Papel Neutro e paletas curadas](./docs/adr/0004-design-system-papel-neutro-and-themes.md)
- [0005 — Modelo bilateral de compartilhamento Família](./docs/adr/0005-family-sharing-bilateral-model.md)
- [0006 — Rankings em documento único e estratégia de `rankSummary`](./docs/adr/0006-rankings-single-document-and-summary-strategy.md)
- [0007 — Catálogo de mídias ao vivo com coalescing e fallback](./docs/adr/0007-live-media-catalog-coalescing-and-fallback.md)
- [0008 — Ambiente de desenvolvimento local em WSL2 + Docker](./docs/adr/0008-wsl2-docker-dev-environment.md)

---

## Licença

Distribuído sob a licença **MIT**. Consulte o arquivo [LICENSE](./LICENSE) para mais detalhes.
