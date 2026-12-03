# Bookself — Gestão de Livros, Leitura Bíblica e Mídia Pessoal

Monorepo para gerenciamento de biblioteca pessoal (livros e, futuramente, filmes, séries e músicas) e acompanhamento detalhado de leitura da Bíblia.

Projetado com foco em **custo zero de operação** utilizando o **Free Tier do Google Cloud e Firebase** (Cloud Run + Cloud Firestore + Firebase Auth).

---

## Stack Principal

- **Backend (`apps/api`)**: Go 1.24+, arquitetura modular por domínio, OpenAPI 3.1, deploy em **Google Cloud Run**.
- **Banco e Auth (`infra/firebase`)**: **Cloud Firestore** + **Firebase Authentication** (acessados exclusivamente pela API Go).
- **Web (`apps/web`)**: Next.js 15 (App Router) + Tailwind CSS + shadcn/ui + busca Open Library.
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

# 2. Subir Web (Next.js) — funciona em modo offline ou conectado à API Go
pnpm web:dev

# 3. Subir API Go (em outro terminal, requer Go 1.24+)
cd apps/api && STORAGE_BACKEND=file go run ./cmd/server

# 4. Subir Mobile (Expo)
pnpm mobile:dev

# 5. Subir Firebase Emulators (opcional para testar Auth real localmente)
pnpm emulators
```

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
- [docs/architecture.md](./docs/architecture.md) — Arquitetura do sistema, estratégia de Free Tier e roadmap.
- [docs/data-model.md](./docs/data-model.md) — Modelagem do Cloud Firestore e regras de acesso.
- [docs/deployment-gcp.md](./docs/deployment-gcp.md) — Guia de provisionamento e deploy gratuito no Google Cloud / Firebase / Vercel / Expo.
- [docs/adr/0001-tech-stack-and-monorepo.md](./docs/adr/0001-tech-stack-and-monorepo.md) — Registro da decisão arquitetural inicial.
