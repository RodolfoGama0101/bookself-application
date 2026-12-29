# AGENTS.md — Guia de Engenharia, Padrões e Regras do Monorepo

Este arquivo define as regras arquiteturais, convenções de código, padrões de commit e fluxos de trabalho obrigatórios para humanos e agentes de IA que contribuem neste repositório.

---

## 1. Visão Geral e Stack Oficial

Aplicação multiplataforma para **gestão de livros**, **progresso de leitura da Bíblia**, **filmes e séries**, **coleções/vitrines**, **rankings** e **Família**, projetada para operar dentro do **Free Tier do Google Cloud / Firebase**.

| Camada                 | Tecnologia                                                                         | Hospedagem / Runtime                  |
| :--------------------- | :--------------------------------------------------------------------------------- | :------------------------------------ |
| **Backend API**        | Go 1.26+ (Monólito Modular em `internal/`)                                         | Google Cloud Run (Always Free)        |
| **Banco de Dados**     | Cloud Firestore (Native Mode)                                                      | Google Cloud / Firebase (Always Free) |
| **Autenticação**       | Firebase Authentication (ID Token JWT validado na API Go)                          | Firebase Auth (Free Tier)             |
| **Web Frontend**       | Next.js 15 (App Router, static export, PWA) + Tailwind CSS + shadcn/ui             | Firebase Hosting (Free Tier)          |
| **Mobile**             | React Native (Expo 53 + Expo Router) + `StyleSheet.create` (`useThemedStyles`)     | Expo EAS (Free Tier)                  |
| **Monorepo & Tooling** | pnpm workspaces + Turborepo + ESLint + Prettier + Lefthook + Commitlint            | Node.js 22+                           |
| **Contrato API**       | OpenAPI 3.1 (`apps/api/openapi/openapi.yaml`) → TypeScript (`packages/api-client`) | API-First                             |

---

## 2. Estrutura do Monorepo

```text
bookself-aplication/
├── AGENTS.md                  # Regras e padrões deste repositório
├── README.md                  # Documentação inicial e setup local
├── SECURITY.md                # Política de reporte de vulnerabilidades
├── apps/
│   ├── api/                   # Backend Go (cmd/server, internal/{bible,books,catalog,collections,family,platform,rankings,users}, openapi/)
│   ├── web/                   # Frontend Next.js (static export + PWA) + Tailwind + shadcn/ui
│   └── mobile/                # App React Native (Expo + StyleSheet/useThemedStyles)
├── packages/
│   ├── api-client/            # Cliente HTTP e tipos TypeScript gerados a partir do OpenAPI (NÃO editar manualmente arquivos gerados)
│   ├── shared/                # Schemas Zod v4, tokens de design, catálogo dos 66 livros da Bíblia e utilitários puros compartilhados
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

## 4. Fluxo de Git e Pull Requests (Obrigatório)

A branch `main` é **protegida** no GitHub: pushes diretos são bloqueados e toda alteração deve entrar via **Pull Request** com os 4 status checks obrigatórios verdes.

### 4.1. Nomenclatura de Branches

Crie sempre uma branch a partir de `origin/main` atualizado, usando o padrão:

```text
<type>/<issue>-<descricao-curta-em-kebab-case>
```

- Quando houver issue associada: `feat/40-editorial-cobalt-design-system`, `fix/52-bible-chapter-sync`, `refactor/61-media-cards`.
- Quando não houver issue associada: `docs/git-workflow`, `chore/update-deps`, `ci/cache-pnpm`.
- **Nunca** trabalhe ou tente dar `git push` diretamente em `main`.

### 4.2. Ciclo Completo de Trabalho

1. **Sincronizar a base antes de começar:**
   ```bash
   git fetch origin
   git checkout -b <type>/<issue>-<slug> origin/main
   ```
2. **Desenvolver em commits atômicos** seguindo a Seção 3 (`Conventional Commits`), deixando os hooks do `lefthook` (`eslint`, `prettier`, `commitlint`) validarem cada commit.
3. **Manter a branch atualizada com `origin/main`** antes de abrir ou atualizar o PR:
   ```bash
   git fetch origin
   git rebase origin/main
   ```
   _(Após resolver eventuais conflitos, reexecute lint, typecheck, build e testes.)_
4. **Enviar a branch para o remoto:**
   ```bash
   git push -u origin <type>/<issue>-<slug>
   ```
5. **Abrir Pull Request para `main`:**
   - Título claro seguindo Conventional Commits (ex.: `feat(repo): apply Papel Neutro design system (#92)`).
   - Descrição com: resumo objetivo das mudanças, referência à issue (`Closes #<numero>`) e evidências das validações locais.
6. **Checks obrigatórios do CI (`.github/workflows/ci.yml`):**
   - `Conventional Commits` (`commitlint` em todos os commits do PR)
   - `Lint, Format, Typecheck & Test (JS/TS)` (`eslint`, `prettier`, `tsc`, testes, `web:build:hosting` e verificação de `packages/api-client`)
   - `Go Vet & Test` (`gofmt`, `go vet`, regras do Firestore e `go test -race`)
   - `Web smoke with Firebase emulators` (fluxos reais no Playwright)
7. **Merge e limpeza:**
   - Faça o merge somente após aprovação/checks verdes (preferencialmente **Squash and merge** para manter histórico linear e limpo em `main`).
   - Remova a branch remota e atualize sua `main` local (`git checkout main && git pull --ff-only origin main && git branch -d <branch>`).

---

## 5. Regras de Arquitetura e Limites de Domínio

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
   - O domínio `catalog` opera sobre a entidade polimórfica `mediaItems` com campo discriminador `type` (`book`, `movie`, `series`) e campo `details` tipado por mídia.
   - Estantes (`collections`), tags, avaliações e logs de consumo (`consumptionLogs`) devem permanecer agnósticos ao tipo de mídia.

---

## 6. Padrões de Código por Linguagem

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

#### Sistema Visual, Simplicidade Progressiva e Validação por Tela (`apps/web` e `apps/mobile`)

- **Identidade visual única — Papel Neutro + Tinta & Verde-Musgo**:
  - Os tokens compartilhados em `packages/shared/src/design-tokens.ts` (`DESIGN_TOKENS`) são a **única fonte de verdade** para Web Desktop, Web Mobile e Mobile Native (Expo).
  - Tema Claro: fundo `#FAFAFA`, cartões `#FFFFFF`, superfícies sutis `#F4F4F5`, bordas `#E4E4E7`, texto `#111827`, ação principal `#18181B`, destaque de progresso/conclusão `#15803D`.
  - Tema Escuro: fundo `#09090B`, cartões `#111113`, superfícies sutis `#18181B`, bordas `#27272A`, texto `#FAFAFA`, ação principal `#FAFAFA`, destaque de progresso/conclusão `#4ADE80`.
  - Superfícies flat com bordas hairline de `1px` (`rounded-xl` em cards, `rounded-lg` em controles), sem sombras pesadas, gradientes decorativos ou excesso de cores.
- **Tipografia única**:
  - **Web**: `Plus Jakarta Sans` (`@fontsource-variable/plus-jakarta-sans`) em todo o app (títulos, corpo e métricas com `tabular-nums` via `.font-metric`).
  - **Mobile Native (Expo)**: fonte do sistema (`SF Pro` no iOS / `Roboto` no Android) com a mesma escala de tamanhos, pesos e `fontVariant: ['tabular-nums']`.
  - Evitar serifas decorativas, caixa alta (`ALL CAPS`) em rótulos e múltiplas fontes competindo na mesma tela.
- **Navegação unificada (Web Desktop = Web Mobile = Mobile Native)**:
  - **Web Desktop (`lg:` ≥ 1024 px)**: barra lateral fixa estreita de `224 px` com 4 links principais (**Início**, **Bíblia**, **Livros**, **Mídias**), grupo secundário (**Coleções**, **Conquistas**, **Família**) separado por divisor e acesso à **Conta** no rodapé; área de conteúdo centralizada em `max-w-4xl` (`960 px`).
  - **Web Mobile (`< 1024 px`)**: cabeçalho compacto `h-14` com marca e atalhos sutis para **Coleções**, **Conquistas** e **Família**, mais barra inferior fixa com 5 destinos (**Início**, **Bíblia**, **Livros**, **Mídias**, **Conta**).
  - **Mobile Native (Expo)**: mesmas 5 abas na barra inferior nativa e rotas secundárias (**Coleções**, **Conquistas**, **Família**, **Vitrine**) em navegação _push_.
- **Simplicidade Progressiva**:
  - **1 foco principal por tela**: comece pelo essencial e direto ao ponto; recursos secundários ou avançados (importação, filtros extras, citações, compartilhamento) ficam em modais, gavetas ou abas sob demanda.
  - Priorize espaço em branco, alinhamento consistente e hierarquia tipográfica clara em vez de empilhar cartões.
- **Política obrigatória de `shadcn/ui` na Web**:
  - Todo elemento de UI interativo e estrutural em `apps/web` deve usar os componentes **shadcn/ui** em `apps/web/src/components/ui/` (`Button`, `Input`, `Textarea`, `Select`, `DatePicker`, `Checkbox`, `Switch`, `ToggleGroup`, `Collapsible`, `Dialog`, `AlertDialog`, `Popover`, `Calendar`, `Card`, `Badge`, `Alert`, `Progress`, `Separator`, `Skeleton`, `Label`, `Field`).
  - **Proibido HTML nativo cru fora de `components/ui/`**: páginas e componentes de domínio nunca devem renderizar `<button>`, `<input>`, `<select>`, `<textarea>`, `<input type="date">` ou `NativeSelect` diretamente.
  - **Evolução do design system**: quando um padrão de UI necessário ainda não existir em `apps/web/src/components/ui/`, adicione o componente oficial shadcn/ui (baseado em Radix UI, respeitando `apps/web/components.json`) em vez de criar um controle ad-hoc.
  - **Armadilha do Radix `Select`**: `<SelectItem value="">` não é suportado; para opções "Todos/Todas" com estado vazio (`""`), use um sentinela (ex.: `'__all__'`) e converta na borda do componente.
- **Responsividade mobile-first**:
  - Projetar sempre para `360px+` sem overflow horizontal (grades e toolbars colapsam com `grid-cols-1` / `flex-col` e expandem em `sm:`/`lg:`).
  - Alvos de toque confortáveis (`>= 40px–44px` no Web mobile e `>= 48px` no Mobile Native; `min-h-9` no mínimo para filtros/chips).
  - Manter `text-base sm:text-sm` em campos de formulário para evitar zoom automático no iOS Safari.
  - Respeitar `env(safe-area-inset-bottom)` em barras fixas inferiores e modais.
  - Nunca depender apenas de `hover` para exibir detalhes ou ações essenciais (sempre suportar toque e foco via teclado).
- **Ritual obrigatório de entrega por tela**:
  1. Planejar a tela isoladamente (objetivo, hierarquia visual, estados vazio/erro/carregamento e paridade Web ↔ Mobile).
  2. Implementar Web e Mobile seguindo `DESIGN_TOKENS` e `shadcn/ui`.
  3. Validar visualmente no navegador (`browser` / Playwright) em **Desktop (`1440×900`)** e **Mobile (`390×844`)**, nos temas **Claro** e **Escuro**, conferindo ausência de overflow horizontal (`scrollWidth <= innerWidth`), contraste, alinhamento e interações principais.
  4. Executar `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` e `pnpm web:build:hosting`.
- **Verificação automatizada**: esta política é validada em CI pelos testes `packages/shared/src/accessibility.test.ts`, `packages/shared/src/design-tokens.test.ts`, `apps/web/src/lib/a11y-audit.test.ts` e `apps/mobile/src/lib/a11y-audit.test.ts` (`pnpm test`).

---

## 7. Ambiente de Desenvolvimento Local (WSL Ubuntu + Docker)

A stack de desenvolvimento **não** usa mais servidor homelab remoto. Tudo roda localmente via **Docker Engine nativo no WSL Ubuntu** usando `docker-compose.dev.yml` (sem depender do Docker Desktop).

### Onde testar (URLs oficiais em dev)

A stack usa portas dedicadas na faixa `47xxx` no host (evitando conflitos com portas comuns como `3000`, `4000` e `8080`; internamente nos containers permanecem as portas padrão):

| Serviço                | Endereço                        | Observação                                  |
| :--------------------- | :------------------------------ | :------------------------------------------ |
| **Web (Next.js HMR)**  | `http://localhost:47300`        | Frontend dev com Fast Refresh               |
| **API Go (Air)**       | `http://localhost:47080/health` | Backend Go com reload automático            |
| **Firebase UI**        | `http://localhost:47400`        | Interface dos emuladores                    |
| **Firestore Emulator** | `localhost:47081`               | Dados persistidos no volume `firebase-data` |
| **Auth Emulator**      | `http://localhost:47099`        | Autenticação local (`AUTH_MODE=hybrid`)     |

### Comandos rápidos (a partir da raiz no Windows)

- `.\bookself status` — conferir containers ativos no WSL Ubuntu e testar os endpoints HTTP (`:47300`, `:47080/health`, `:47400`).
- `.\bookself up` — subir/reconstruir a stack em background no WSL Ubuntu.
- `.\bookself dev` — subir a stack e iniciar `docker compose watch` (sincronização para hot reload).
- `.\bookself logs [web|api|firebase-emulators]` — acompanhar logs em tempo real.
- `.\bookself down` — parar containers preservando volumes.
- `.\bookself reset` — parar containers e apagar volumes de dados.
- `.\bookself test` — executar `go vet` + `go test -race` e testes JS/TS em containers Docker no WSL Ubuntu.
- Dentro do WSL Ubuntu (ou Linux/macOS), use `./scripts/env.sh <comando>`.
- Se o daemon Docker não responder no WSL Ubuntu: `wsl -d Ubuntu -u root -- systemctl start docker`.

> **Nota para agentes de IA:** antes de testar no navegador ou rodar smoke tests, execute `.\bookself status`. Se os serviços estiverem offline, suba com `.\bookself up` e valide em `http://localhost:47300` (Web), `http://localhost:47080/health` (API) e `http://localhost:47400` (Firebase UI). Nunca assuma IP de servidor remoto (`192.168.18.110` / `ssh://dell-server`).

---

## 8. Segurança, Variáveis de Ambiente e Segredos

- **Nunca** commite arquivos `.env`, service accounts (`*service-account*.json`), chaves privadas ou credenciais do Google Cloud.
- Toda nova variável de ambiente deve ser documentada no respectivo `.env.example` com valores seguros de desenvolvimento local.
- Em desenvolvimento local, use a **Firebase Emulator Suite** (`infra/firebase/firebase.json`) com `FIRESTORE_EMULATOR_HOST` e `FIREBASE_AUTH_EMULATOR_HOST`.
- Em produção no Cloud Run, utilize **Service Account com menor privilégio** (Workload Identity / IAM do Cloud Run) sem arquivos JSON estáticos na imagem Docker.

---

## 9. Checklist Obrigatório Antes de Finalizar Qualquer Tarefa

Para agentes de IA e contribuidores, antes de concluir uma entrega:

1. **Branch dedicada**: confirmar que o trabalho está em uma branch criada a partir de `origin/main` (nunca diretamente em `main`).
2. **Lint & Formatação**: rodar `pnpm lint` (`npx --no-install eslint .`) e `pnpm format:check` (`npx --no-install prettier --check .`) sem erros (no Windows, validar ao menos todos os arquivos modificados com `npx --no-install prettier --check <arquivos>` em LF).
3. **Typecheck**: rodar `pnpm typecheck` sem erros em todos os pacotes TS.
4. **Testes JS/TS**: rodar `pnpm test` e garantir que todos os testes passem.
5. **Backend Go** _(sempre que alterar `apps/api`)_: rodar `gofmt -l .`, `go vet ./...` e `go test -race ./...` dentro de `apps/api`.
6. **UI Web (`apps/web`)**: confirmar uso exclusivo de componentes shadcn/ui fora de `components/ui/` e responsividade mobile (`360px+`, alvos de toque, safe areas e sem dependência exclusiva de hover).
7. **Contrato & Documentação**:
   - Se alterou endpoints ou payloads: atualizou `apps/api/openapi/openapi.yaml` e `packages/api-client`?
   - Se mudou modelagem ou decisão arquitetural: atualizou `docs/data-model.md`, `docs/architecture.md` ou criou um novo ADR em `docs/adr/`?
8. **Conventional Commit & Pull Request**: garantir que todos os commits respeitam `commitlint.config.mjs`, fazer `git rebase origin/main` se necessário, enviar a branch e abrir o PR para `main` referenciando a issue (`Closes #<n>`).
