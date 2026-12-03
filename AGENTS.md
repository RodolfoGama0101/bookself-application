# AGENTS.md — Guia de Engenharia, Padrões e Regras do Monorepo

Este arquivo define as regras arquiteturais, convenções de código, padrões de commit e fluxos de trabalho obrigatórios para humanos e agentes de IA que contribuem neste repositório.

---

## 1. Visão Geral e Stack Oficial

Aplicação multiplataforma para **gestão de livros**, **progresso de leitura da Bíblia** e expansão futura para **filmes, séries e músicas**, projetada para operar dentro do **Free Tier do Google Cloud / Firebase**.

| Camada                 | Tecnologia                                                                         | Hospedagem / Runtime                  |
| :--------------------- | :--------------------------------------------------------------------------------- | :------------------------------------ |
| **Backend API**        | Go 1.24+ (Monólito Modular em `internal/`)                                         | Google Cloud Run (Always Free)        |
| **Banco de Dados**     | Cloud Firestore (Native Mode)                                                      | Google Cloud / Firebase (Always Free) |
| **Autenticação**       | Firebase Authentication (ID Token JWT validado na API Go)                          | Firebase Auth (Free Tier)             |
| **Web Frontend**       | Next.js (App Router) + Tailwind CSS + shadcn/ui                                    | Vercel Free Tier ou Cloud Run         |
| **Mobile**             | React Native (Expo + Expo Router) + NativeWind                                     | Expo EAS (Free Tier)                  |
| **Monorepo & Tooling** | pnpm workspaces + Turborepo + ESLint + Prettier + Lefthook + Commitlint            | Node.js 22+                           |
| **Contrato API**       | OpenAPI 3.1 (`apps/api/openapi/openapi.yaml`) → TypeScript (`packages/api-client`) | API-First                             |

---

## 2. Estrutura do Monorepo

```text
bookself-aplication/
├── AGENTS.md                  # Regras e padrões deste repositório
├── README.md                  # Documentação inicial e setup local
├── apps/
│   ├── api/                   # Backend Go (cmd/server, internal/{platform,catalog,books,bible,users}, openapi/)
│   ├── web/                   # Frontend Next.js + Tailwind + shadcn/ui
│   └── mobile/                # App React Native (Expo + NativeWind)
├── packages/
│   ├── api-client/            # Cliente HTTP e tipos TypeScript gerados a partir do OpenAPI (NÃO editar manualmente arquivos gerados)
│   ├── shared/                # Schemas Zod, catálogo dos 66 livros da Bíblia e utilitários puros compartilhados
│   └── config/                # TSConfig base e presets compartilhados
├── infra/
│   └── firebase/              # Emulators, firestore.rules e firestore.indexes.json
└── docs/
    ├── architecture.md        # Visão arquitetural e limites do Free Tier
    ├── data-model.md          # Modelagem de coleções e documentos no Firestore
    └── adr/                   # Architecture Decision Records
```

### Onde cada código deve ficar

- **Regras de negócio, persistência e validação autoritativa**: sempre em `apps/api/internal/<domínio>`.
- **Constantes puras de domínio e cálculos determinísticos** (ex.: catálogo dos 66 livros da Bíblia, tipos base de mídia, schemas Zod compartilhados): `packages/shared`.
- **Tipos/SDK da API para Web e Mobile**: `packages/api-client` (gerado a partir de `apps/api/openapi/openapi.yaml`).
- **UI Web e componentes shadcn/ui**: `apps/web`.
- **UI Mobile (Expo Router / NativeWind)**: `apps/mobile`.

---

## 3. Conventional Commits (Obrigatório)

Todos os commits devem seguir a especificação **Conventional Commits v1.0.0**, validada automaticamente via `lefthook` + `commitlint` no hook `commit-msg` e no CI.

### Formato

```text
<type>(<scope>): <descrição curta no imperativo>

[corpo opcional explicando o porquê da mudança]

[rodapé opcional: BREAKING CHANGE: ..., Closes #123]
```

### Tipos permitidos (`type`)

| Tipo       | Quando usar                                                               |
| :--------- | :------------------------------------------------------------------------ |
| `feat`     | Nova funcionalidade visível ou endpoint                                   |
| `fix`      | Correção de bug                                                           |
| `refactor` | Refatoração sem alterar comportamento externo                             |
| `docs`     | Documentação (`README.md`, `AGENTS.md`, `docs/`, ADRs)                    |
| `test`     | Adição ou ajuste de testes sem alterar código de produção                 |
| `chore`    | Manutenção, atualização de dependências ou tarefas auxiliares             |
| `ci`       | Workflows do GitHub Actions e pipelines                                   |
| `perf`     | Melhoria mensurável de desempenho ou redução de reads/writes no Firestore |
| `build`    | Alterações em build, Dockerfile, scripts do Turborepo/pnpm                |
| `style`    | Ajustes de formatação/lint sem impacto lógico                             |

### Escopos permitidos (`scope`) — lista fechada em `commitlint.config.mjs`

- `api` — Backend Go (`apps/api`)
- `web` — Frontend Next.js (`apps/web`)
- `mobile` — App Expo / React Native (`apps/mobile`)
- `shared` — Pacote compartilhado (`packages/shared`)
- `api-client` — Cliente/tipos OpenAPI (`packages/api-client`)
- `config` — Presets compartilhados (`packages/config`, ESLint, Prettier, TSConfig)
- `infra` — Firebase rules/indexes, Cloud Run, Terraform/scripts (`infra/`)
- `docs` — Documentação e ADRs (`docs/`, `README.md`, `AGENTS.md`)
- `repo` — Raiz do monorepo, hooks, workspace (`package.json`, `turbo.json`, `lefthook.yml`)

### Exemplos válidos

- `feat(api): add endpoint to toggle bible chapter read status`
- `fix(api): enforce firebase uid from verified jwt context`
- `perf(api): aggregate summary counters to reduce firestore reads`
- `docs(repo): define project standards in AGENTS.md`
- `chore(infra): configure firebase emulator ports`

### Regras de Commit

- Prefira commits pequenos, atômicos e com um único objetivo lógico.
- Nunca use `--no-verify` para pular `commitlint`, `eslint` ou `prettier`.
- Para mudanças incompatíveis de contrato, use `!` após o escopo (ex.: `feat(api)!: change bible progress payload`) e descreva `BREAKING CHANGE:` no rodapé.

---

## 4. Regras de Arquitetura e Limites de Domínio

1. **API Go como única porta para o Firestore**
   - Os clientes (`apps/web` e `apps/mobile`) **NUNCA** acessam o Firestore diretamente.
   - `infra/firebase/firestore.rules` bloqueia qualquer leitura/escrita vinda do SDK cliente (`allow read, write: if false;`).
   - Motivo: centralizar regras de negócio, consistência de agregações, validação de payloads e evolução multi-mídia na API Go.

2. **Autenticação e Isolamento por Usuário (`uid`)**
   - Web e Mobile autenticam via Firebase Authentication e enviam `Authorization: Bearer <Firebase ID Token>`.
   - A API Go verifica o token via middleware e injeta o `uid` no `context.Context`.
   - **Nunca** confie em `userId` vindo do corpo da requisição ou query string; o `uid` vem exclusivamente do token verificado.

3. **Contrato API-First (OpenAPI como fonte da verdade)**
   - Qualquer alteração de rota, payload ou status HTTP deve atualizar `apps/api/openapi/openapi.yaml` e regenerar `packages/api-client`.
   - Nunca edite manualmente arquivos gerados dentro de `packages/api-client`.

4. **Otimização para Firestore Always Free (50k leituras / 20k escritas por dia)**
   - **Proibido N+1 reads**: nunca busque documentos em loop por item de lista.
   - **Plano Bíblico em 1 documento**: o progresso de capítulos de um ciclo (`users/{uid}/biblePlans/{planId}`) armazena o mapa `completedChapters` (`{ "GEN": [1, 2], ... }`) no próprio documento do plano, permitindo carregar 100% do progresso da Bíblia em **1 read**.
   - **Dashboard em 1 read**: mantenha o documento agregado `users/{uid}/stats/summary` atualizado transacionalmente ou em batch na API Go sempre que livros ou capítulos forem modificados.
   - **Paginação obrigatória**: listagens de `mediaItems` e `consumptionLogs` devem usar cursor (`startAfter`) e `limit` explícito (padrão `20`, máximo `50`).

5. **Extensibilidade Multi-mídia**
   - O domínio `catalog` opera sobre a entidade polimórfica `mediaItems` com campo discriminador `type` (`book` inicialmente; preparado para `movie`, `music`, `series`) e campo `details` tipado por mídia.
   - Estantes (`collections`), tags, avaliações e logs de consumo (`consumptionLogs`) devem permanecer agnósticos ao tipo de mídia.

---

## 5. Padrões de Código por Linguagem

### Go (`apps/api`)

- Formatação obrigatória com `gofmt`; lint configurado em `apps/api/.golangci.yml`.
- Organize por domínio/feature dentro de `internal/` (`platform`, `catalog`, `books`, `bible`, `users`).
- Propague `context.Context` como primeiro parâmetro em toda função de serviço/repositório.
- Trate todos os erros explicitamente e adicione contexto com `fmt.Errorf("...: %w", err)`; nunca ignore erros silenciosamente.
- Use `log/slog` com output JSON estruturado compatível com Cloud Logging (nunca logue tokens, emails sensíveis ou segredos).
- Escreva testes unitários _table-driven_ para regras de negócio e handlers HTTP.
- Mantenha a imagem Docker enxuta (`distroless/static-debian12:nonroot`, binário estático `CGO_ENABLED=0`) visando cold start rápido no Cloud Run.

### TypeScript (`apps/web`, `apps/mobile`, `packages/*`)

- `"strict": true` e `"noUncheckedIndexedAccess": true` herdados de `packages/config/tsconfig.base.json`.
- Proibido usar `any` (prefira `unknown` + narrowing ou schemas Zod).
- Formatação e lint via **ESLint** (`eslint.config.mjs`) e **Prettier** (`.prettierrc.json`).
- Separe componentes visuais (shadcn/ui no Web; NativeWind no Mobile) de hooks, estado e chamadas à API (`packages/api-client`).
- Regras puras (ex.: cálculo de progresso da Bíblia, validações Zod) ficam em `packages/shared`, nunca duplicadas entre Web e Mobile.

---

## 6. Segurança, Variáveis de Ambiente e Segredos

- **Nunca** commite arquivos `.env`, service accounts (`*service-account*.json`), chaves privadas ou credenciais do Google Cloud.
- Toda nova variável de ambiente deve ser documentada no respectivo `.env.example` com valores seguros de desenvolvimento local.
- Em desenvolvimento local, use a **Firebase Emulator Suite** (`infra/firebase/firebase.json`) com `FIRESTORE_EMULATOR_HOST` e `FIREBASE_AUTH_EMULATOR_HOST`.
- Em produção no Cloud Run, utilize **Service Account com menor privilégio** (Workload Identity / IAM do Cloud Run) sem arquivos JSON estáticos na imagem Docker.

---

## 7. Checklist Obrigatório Antes de Finalizar Qualquer Tarefa

Para agentes de IA e contribuidores, antes de concluir uma entrega:

1. **Lint & Formatação**: rodar `pnpm lint` (`npx --no-install eslint .`) e `pnpm format:check` (`npx --no-install prettier --check .`) sem erros.
2. **Typecheck**: rodar `pnpm typecheck` sem erros em todos os pacotes TS.
3. **Testes JS/TS**: rodar `pnpm test` e garantir que todos os testes passem.
4. **Backend Go** _(sempre que alterar `apps/api`)_: rodar `gofmt -l .`, `go vet ./...` e `go test -race ./...` dentro de `apps/api`.
5. **Contrato & Documentação**:
   - Se alterou endpoints ou payloads: atualizou `apps/api/openapi/openapi.yaml` e `packages/api-client`?
   - Se mudou modelagem ou decisão arquitetural: atualizou `docs/data-model.md`, `docs/architecture.md` ou criou um novo ADR em `docs/adr/`?
6. **Conventional Commit**: garantir que a mensagem de commit sugerida ou criada respeita `commitlint.config.mjs`.
