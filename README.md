# Bookself — Gestão de Livros, Leitura Bíblica e Mídia Pessoal

Monorepo para gerenciamento de biblioteca pessoal (**livros**, **filmes**, **séries** e **músicas**) e acompanhamento detalhado de leitura da **Bíblia**, com o design system **Editorial Cobalt**.

Projetado com foco em **custo zero de operação** utilizando o **Free Tier do Google Cloud e Firebase** (Cloud Run + Cloud Firestore + Firebase Auth).

---

## Stack Principal

- **Backend (`apps/api`)**: Go 1.24+, arquitetura modular por domínio, OpenAPI 3.1, deploy em **Google Cloud Run**.
- **Banco e Auth (`infra/firebase`)**: **Cloud Firestore** + **Firebase Authentication** (acessados exclusivamente pela API Go).
- **Web (`apps/web`)**: Next.js 15 (App Router) + Tailwind CSS + shadcn/ui + busca Open Library/Google Books + catálogo multi-mídia.
- **Mobile (`apps/mobile`)**: React Native (Expo 53 + Expo Router) + NativeWind v4.
- **Shared (`packages/*`)**: `@bookself/shared` (catálogo dos 66 livros da Bíblia, schemas Zod, progresso e streaks), `@bookself/api-client` (cliente gerado via OpenAPI) e `@bookself/config`.
- **Qualidade & Governança**: pnpm workspaces, Turborepo, ESLint, Prettier, Lefthook e Commitlint (Conventional Commits).

---

## Pré-requisitos Locais

| Ferramenta                  | Versão mínima         | Observação                                              |
| :-------------------------- | :-------------------- | :------------------------------------------------------ |
| Node.js                     | 22+ (testado em 24.x) | Executa tooling do monorepo e testes nativos            |
| pnpm                        | 10+                   | Gerenciador de pacotes do workspace (`corepack enable`) |
| Go                          | 1.24+                 | Compilação e testes de `apps/api`                       |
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

# 3. Subir API Go (em outro terminal, requer Go 1.24+)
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
- [Design System do Bookself](./docs/design-system.md) documenta a paleta azul, os temas e os componentes Web e Mobile.
- [Plano de redesenho](./docs/redesign-plan.md) reúne o diagnóstico e a proposta por tela.
- [docs/improvements-roadmap.md](./docs/improvements-roadmap.md) — Auditoria técnica do monorepo e especificação priorizada de melhorias propostas (`MEL-01` a `MEL-40`).
- [docs/ci-and-security.md](./docs/ci-and-security.md) — Pipeline de CI, smoke tests com Firebase Emulators, proteção da `main` e triagem de dependências.
- [docs/architecture.md](./docs/architecture.md) — Arquitetura do sistema, estratégia de Free Tier e evolução do sistema.
- [docs/data-model.md](./docs/data-model.md) — Modelagem do Cloud Firestore e regras de acesso.
- [docs/deployment-gcp.md](./docs/deployment-gcp.md) — Guia de provisionamento e deploy gratuito no Google Cloud / Firebase / Vercel / Expo.
- [docs/adr/0001-tech-stack-and-monorepo.md](./docs/adr/0001-tech-stack-and-monorepo.md) — Registro da decisão arquitetural inicial.
