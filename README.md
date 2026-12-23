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

## Ambiente de Desenvolvimento com Docker e Hot Reload (Homelab)

Por padrão, os comandos `.\bookself` sobem a stack diretamente no servidor homelab (`ssh://dell-server`, `192.168.18.110`) usando `docker-compose.dev.yml` com **hot reload**:

- **API Go (`:8080`)**: usa **Air** (`apps/api/Dockerfile.dev`) com cache de módulos/build para recompilar e recarregar o binário dentro do próprio container.
- **Web Next.js (`:3001`)**: roda `next dev` com HMR/Fast Refresh (usa a porta `3001` no homelab para não conflitar com o Grafana em `:3000`).
- **Firebase Emulators (`:4000/:8081/:9099`)**: persistem dados em volume nomeado (`firebase-data`) entre reinicializações.

```powershell
.\bookself dev     # Sobe a stack no homelab e ativa o watch automatico (recomendado)
.\bookself up      # Sobe Web (:3001), API Go (:8080) e Firebase Emulators (:4000/:8081/:9099)
.\bookself watch   # Sincroniza alteracoes locais nos containers sem reiniciar
.\bookself status  # Mostra status dos containers e testa os endpoints HTTP
.\bookself logs    # Acompanha logs em tempo real (opcional: .\bookself logs api)
.\bookself down    # Desliga os containers preservando os volumes de dados
.\bookself reset   # Desliga tudo e limpa os volumes de dados
.\bookself test    # Executa go vet + go test -race e testes JS/TS via Docker local
```

Para usar o Docker Desktop local em vez do homelab, adicione `-Local` (ex.: `.\bookself dev -Local`) ou defina `BOOKSELF_LOCAL=1` ao usar `./scripts/env.sh`.

Também disponível via `pnpm env:dev`, `pnpm env:up`, `pnpm env:watch`, `pnpm env:status`, `pnpm env:down`, `pnpm env:test` ou `./scripts/env.sh` no Linux/macOS.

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
- [docs/ci-and-security.md](./docs/ci-and-security.md) — Pipeline de CI, smoke tests com Firebase Emulators, proteção da `main` e triagem de dependências.
- [docs/architecture.md](./docs/architecture.md) — Arquitetura do sistema, estratégia de Free Tier e evolução do sistema.
- [docs/data-model.md](./docs/data-model.md) — Modelagem do Cloud Firestore e regras de acesso.
- [docs/deployment-gcp.md](./docs/deployment-gcp.md) — Guia de provisionamento e deploy gratuito no Google Cloud / Firebase / Vercel / Expo.
- [docs/adr/0001-tech-stack-and-monorepo.md](./docs/adr/0001-tech-stack-and-monorepo.md) — Registro da decisão arquitetural inicial.
