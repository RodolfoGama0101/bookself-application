# Bookself — Gestão de Livros, Leitura Bíblica e Mídia Pessoal

Monorepo para gerenciamento de biblioteca pessoal (livros e, futuramente, filmes, séries e músicas) e acompanhamento detalhado de leitura da Bíblia.

Projetado com foco em **custo zero de operação** utilizando o **Free Tier do Google Cloud e Firebase** (Cloud Run + Cloud Firestore + Firebase Auth).

---

## Stack Principal

- **Backend (`apps/api`)**: Go 1.24+, arquitetura modular por domínio, OpenAPI 3.1, deploy em **Google Cloud Run**.
- **Banco e Auth (`infra/firebase`)**: **Cloud Firestore** + **Firebase Authentication** (acessados exclusivamente pela API Go).
- **Web (`apps/web`)**: Next.js (App Router) + Tailwind CSS + shadcn/ui _(bootstrap na Fase 1)_.
- **Mobile (`apps/mobile`)**: React Native (Expo + Expo Router) + NativeWind _(bootstrap na Fase 1)_.
- **Shared (`packages/*`)**: `@bookself/shared` (catálogo dos 66 livros da Bíblia, tipos e helpers), `@bookself/api-client` (cliente gerado via OpenAPI) e `@bookself/config`.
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

## Comandos Principais

```bash
# Instalar dependências do monorepo
pnpm install

# Lint e checagem de formatação (ESLint + Prettier)
pnpm lint
pnpm format:check

# Corrigir lint e formatação automaticamente
pnpm lint:fix
pnpm format

# Verificação de tipos em todos os pacotes TypeScript
pnpm typecheck

# Executar testes TypeScript do monorepo
pnpm test

# Executar testes da API Go
cd apps/api && go test -race ./...
```

---

## Documentação

- [AGENTS.md](./AGENTS.md) — Padrões de projeto, regras de arquitetura, Conventional Commits e checklist de qualidade.
- [docs/architecture.md](./docs/architecture.md) — Arquitetura do sistema, estratégia de Free Tier e roadmap.
- [docs/data-model.md](./docs/data-model.md) — Modelagem do Cloud Firestore e regras de acesso.
- [docs/adr/0001-tech-stack-and-monorepo.md](./docs/adr/0001-tech-stack-and-monorepo.md) — Registro da decisão arquitetural inicial.
