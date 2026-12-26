# Bookself — Gestão de Livros, Leitura Bíblica e Mídia Pessoal

Monorepo para gerenciamento de biblioteca pessoal (**livros**, **filmes** e **séries**), coleções, rankings, compartilhamento **Família** e acompanhamento detalhado de leitura da **Bíblia**, com o design system **Papel Neutro + Tinta & Verde-Musgo** e 5 paletas curadas.

Projetado com foco em **custo zero de operação** utilizando o **Free Tier do Google Cloud e Firebase** (Cloud Run + Cloud Firestore + Firebase Auth + Firebase Hosting).

---

## Stack Principal

- **Backend (`apps/api`)**: Go 1.26+, arquitetura modular por domínio (`bible`, `books`, `catalog`, `collections`, `family`, `platform`, `rankings`, `reading`, `users`), OpenAPI 3.1, deploy em **Google Cloud Run**.
- **Banco, Auth e Hosting (`infra/firebase`)**: **Cloud Firestore** + **Firebase Authentication** (acessados exclusivamente pela API Go) + **Firebase Hosting** (exportação estática da Web + PWA).
- **Web (`apps/web`)**: Next.js 15 (App Router, static export, PWA) + Tailwind CSS + shadcn/ui + busca Open Library/Google Books + catálogo multi-mídia.
- **Mobile (`apps/mobile`)**: React Native (Expo 53 + Expo Router) + `StyleSheet.create` (`useThemedStyles`).
- **Shared (`packages/*`)**: `@bookself/shared` (catálogo dos 66 livros da Bíblia, schemas Zod v4, tokens de design, utilitários de progresso e streaks), `@bookself/api-client` (cliente gerado via OpenAPI) e `@bookself/config`.
- **Qualidade & Governança**: pnpm workspaces, Turborepo, ESLint, Prettier, Lefthook e Commitlint (Conventional Commits).

---

## Pré-requisitos Locais

| Ferramenta                  | Versão mínima         | Observação                                              |
| :-------------------------- | :-------------------- | :------------------------------------------------------ |
| Node.js                     | 22+ (testado em 24.x) | Executa tooling do monorepo e testes nativos            |
| pnpm                        | 10+                   | Gerenciador de pacotes do workspace (`corepack enable`) |
| Go                          | 1.26+                 | Compilação e testes de `apps/api`                       |
| Docker                      | Atual                 | Build de container da API e testes locais               |
| Firebase CLI                | Atual                 | Emuladores locais de Firestore e Auth                   |
| Google Cloud CLI (`gcloud`) | Atual                 | Deploy no Cloud Run / Artifact Registry                 |

---

## Como Rodar Localmente

```bash
# 1. Instalar dependências do monorepo
pnpm install

# 2. Subir Web (Next.js) — conectada à API Go e Firebase (ou emuladores locais)
pnpm web:dev

# 3. Subir API Go (em outro terminal, requer Go 1.26+)
cd apps/api && STORAGE_BACKEND=file go run ./cmd/server

# 4. Subir Mobile (Expo)
pnpm mobile:dev

# 5. Subir Firebase Emulators (para testar Auth e Firestore localmente)
pnpm emulators
```

---

## Ambiente de Desenvolvimento com Docker (WSL Ubuntu)

A stack de desenvolvimento roda localmente via **Docker Engine nativo dentro do WSL Ubuntu** (`docker-compose.dev.yml`) com **hot reload**, sem precisar de servidor externo nem do Docker Desktop:

- **Web Next.js (`http://localhost:47300`)**: roda `next dev` com HMR/Fast Refresh.
- **API Go (`http://localhost:47080/health`)**: usa **Air** (`apps/api/Dockerfile.dev`) com cache de módulos/build para recompilar e recarregar o binário dentro do próprio container.
- **Firebase Emulators (`http://localhost:47400`)**: Firestore em `localhost:47081` e Auth em `http://localhost:47099`, com dados persistidos no volume `firebase-data`.

### Como usar (no PowerShell ou CMD do Windows)

Os comandos `.\bookself` já chamam o Docker do WSL Ubuntu automaticamente:

```powershell
.\bookself dev     # Sobe a stack no WSL Ubuntu e ativa o watch automatico (recomendado)
.\bookself up      # Sobe Web (:47300), API Go (:47080) e Firebase Emulators (:47400/:47081/:47099)
.\bookself watch   # Sincroniza alteracoes locais nos containers sem reiniciar
.\bookself status  # Mostra status dos containers e testa os endpoints HTTP
.\bookself logs    # Acompanha logs em tempo real (opcional: .\bookself logs api)
.\bookself down    # Desliga os containers preservando os volumes de dados
.\bookself reset   # Desliga tudo e limpa os volumes de dados
.\bookself test    # Executa go vet + go test -race e testes JS/TS em containers Docker
```

Se quiser rodar diretamente **de dentro do WSL Ubuntu** (ou Linux/macOS), use `./scripts/env.sh <comando>` (ex.: `./scripts/env.sh dev`).
Caso prefira usar o Docker Desktop no Windows em vez do WSL Ubuntu, passe `-Desktop` (ex.: `.\bookself dev -Desktop`).

### Se o Docker do WSL Ubuntu estiver parado

```powershell
wsl -d Ubuntu -u root -- systemctl start docker
```

Se um novo ambiente WSL Ubuntu apresentar erro de DNS no Go (`lookup proxy.golang.org on 10.255.255.254:53: no such host`) durante o build da API, configure DNS público no daemon Docker do WSL Ubuntu:

```powershell
'{"dns": ["1.1.1.1", "8.8.8.8"]}' | wsl -d Ubuntu -u root -- tee /etc/docker/daemon.json
wsl -d Ubuntu -u root -- systemctl restart docker
```

Também disponível via `pnpm env:dev`, `pnpm env:up`, `pnpm env:watch`, `pnpm env:status`, `pnpm env:down`, `pnpm env:test` e `pnpm env:reset`.

---

## Comandos de Qualidade e Contrato

```bash
pnpm lint          # ESLint em todo o workspace
pnpm format:check  # Checagem de formatação Prettier
pnpm typecheck     # TypeScript strict em todos os pacotes/apps
pnpm test          # Testes unitários JS/TS
pnpm api:generate  # Regenera packages/api-client a partir do OpenAPI
cd apps/api && go test -race ./...
```

---

## Documentação

- [AGENTS.md](./AGENTS.md) — Padrões de projeto, regras de arquitetura, Conventional Commits e checklist de qualidade.
- [SECURITY.md](./SECURITY.md) — Política de reporte de vulnerabilidades e escopo de segurança.
- [Design System do Bookself](./docs/design-system.md) — Paleta Papel Neutro + 5 temas curados, tipografia e componentes Web e Mobile.
- [Plano de redesenho](./docs/redesign-plan.md) — Diagnóstico histórico e reconstrução por tela.
- [docs/improvements-roadmap.md](./docs/improvements-roadmap.md) — Auditoria técnica do monorepo e especificação priorizada de melhorias propostas (`MEL-01` a `MEL-40`).
- [docs/ci-and-security.md](./docs/ci-and-security.md) — Pipeline de CI, smoke tests com Firebase Emulators, proteção da `main` e triagem de dependências.
- [docs/architecture.md](./docs/architecture.md) — Arquitetura do sistema, estratégia de Free Tier e evolução do sistema.
- [docs/data-model.md](./docs/data-model.md) — Modelagem do Cloud Firestore e regras de acesso.
- [docs/deployment-gcp.md](./docs/deployment-gcp.md) — Guia de provisionamento e deploy gratuito no Google Cloud / Firebase Hosting / Expo.
- **ADRs (Architecture Decision Records):**
  - [0001 — Stack tecnológica e monorepo](./docs/adr/0001-tech-stack-and-monorepo.md)
  - [0002 — Remoção do NativeWind e adoção de `StyleSheet.create` + `useThemedStyles` no Mobile](./docs/adr/0002-mobile-stylesheet-and-themed-styles.md)
  - [0003 — Web estática no Firebase Hosting](./docs/adr/0003-static-web-firebase-hosting.md)
  - [0004 — Design system Papel Neutro e paletas curadas](./docs/adr/0004-design-system-papel-neutro-and-themes.md)
  - [0005 — Modelo bilateral de compartilhamento Família](./docs/adr/0005-family-sharing-bilateral-model.md)
  - [0006 — Rankings em documento único e estratégia de `rankSummary`](./docs/adr/0006-rankings-single-document-and-summary-strategy.md)
  - [0007 — Catálogo de mídias ao vivo com coalescing e fallback](./docs/adr/0007-live-media-catalog-coalescing-and-fallback.md)
  - [0008 — Ambiente de desenvolvimento local em WSL2 + Docker](./docs/adr/0008-wsl2-docker-dev-environment.md)
