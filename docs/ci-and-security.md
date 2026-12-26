# Pipeline de CI, Smoke Tests e Segurança

Este documento descreve as verificações obrigatórias do Bookself antes do merge na `main`, os fluxos reproduzíveis com a **Firebase Emulator Suite**, as garantias de logs sem dados pessoais e a triagem contínua de dependências.

---

## 1. Proteção da branch `main` e Checks Obrigatórios

A branch `main` exige Pull Request, histórico linear (via _Squash and merge_) e aprovação dos 4 status checks configurados em [`.github/workflows/ci.yml`](../.github/workflows/ci.yml):

| Check obrigatório                   | Workflow / Job | Escopo validado                                                                                                                                              |
| :---------------------------------- | :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Conventional Commits`              | `commitlint`   | Todos os commits do PR em conformidade com [`commitlint.config.mjs`](../commitlint.config.mjs)                                                               |
| `Lint, Format, Typecheck & Test`    | `js-workspace` | `eslint .`, `prettier --check .`, `turbo run typecheck`, `turbo run test`, `pnpm audit --audit-level high`, `web:build:hosting` e diff OpenAPI               |
| `Go Vet & Test`                     | `go-api`       | `gofmt -l .`, `go vet ./...`, `govulncheck ./...`, `scripts/firestore-rules-smoke.mjs` e `go test -p 1 -race -count=1 ./...` com Firebase Emulators          |
| `Web smoke with Firebase emulators` | `web-smoke`    | Build da API Go e Next.js `standalone`, execução contra Auth + Firestore Emulators e validação E2E em Chromium ([`web-smoke.mjs`](../scripts/web-smoke.mjs)) |

---

## 2. Fluxos Reproduzíveis com Firebase Emulators

### Regras do Firestore (`scripts/firestore-rules-smoke.mjs`)

As regras em [`infra/firebase/firestore.rules`](../infra/firebase/firestore.rules) bloqueiam qualquer leitura ou escrita direta do SDK cliente (`allow read, write: if false;`). O script `scripts/firestore-rules-smoke.mjs` valida no emulador que requisições REST diretas recebem `HTTP 403` em todos os cenários:

- Usuário autenticado tentando ler ou gravar em seus próprios documentos (`users/{uid}/mediaItems/...`).
- Cliente não autenticado tentando ler ou gravar documentos de usuários (`users/{uid}/mediaItems/...`).
- Cliente autenticado ou não autenticado tentando ler ou gravar vitrines públicas (`sharedCollections/...`).
- Usuário autenticado tentando acesso cruzado em documentos de outro usuário (`users/{otherUid}/stats/summary`, `users/{otherUid}/biblePlans/...`).

### Testes de Integração da API Go (`apps/api`)

Quando `FIRESTORE_EMULATOR_HOST` e `FIREBASE_AUTH_EMULATOR_HOST` estão definidos, `go test -p 1 -race -count=1 ./...` executa as suítes reais contra os emuladores (com `-p 1` para evitar contenção de lock transacional entre pacotes no emulador):

- **Regras de negócio, paginação por cursor, concorrência, idempotência e custo constante em leituras**: `internal/books`, `internal/bible`, `internal/catalog`, `internal/collections`, `internal/reading` e `internal/users`.
- **Ciclo completo de conta e isolamento entre contas**: `cmd/server/account_emulator_test.go` valida criação de duas contas, recuperação de senha, verificação de e-mail, isolamento HTTP (`404` entre usuários para livros, planos bíblicos, mídias e coleções), exportação JSON e exclusão completa em Firestore + Firebase Auth.

### Smoke Web E2E (`scripts/web-smoke.mjs`)

Executado em Chromium (Playwright) contra a API Go e Next.js `standalone` ligados aos emuladores:

1. Redirecionamento automático da rota raiz para `/login` e ausência de modo demonstração.
2. Cadastro de primeira conta sintética e confirmação da tela inicial (`Sua biblioteca`).
3. Criação de livro, atualização de progresso de páginas (`10`), criação de plano bíblico + marcação de capítulo (`GEN 1`) e salvamento de mídia (`Filme do teste`).
4. Recarregamento e navegação pelas rotas reais (`/books`, `/media?saved`, `/bible`) validando persistência e renderização na UI.
5. Encerramento de sessão em `/account`, cadastro de segunda conta sintética e confirmação de isolamento total (`404` na API para recursos da primeira conta e estante vazia na UI).

### Smoke Nativo Android (`android-smoke.yml` e `scripts/mobile-smoke/`)

A plataforma Android foi priorizada pelo risco nativo de autenticação, armazenamento offline (`AsyncStorage`) e build Gradle/Expo (o smoke iOS foi removido no PR `#55`). O workflow sob demanda [`.github/workflows/android-smoke.yml`](../.github/workflows/android-smoke.yml) compila o APK release com variáveis apontando para o host do emulador Android (`10.0.2.2`) e executa os fluxos Maestro [`register.yml`](../scripts/mobile-smoke/register.yml) e [`library.yml`](../scripts/mobile-smoke/library.yml):

- Cadastro em `/auth` usando os `testID`s padronizados (`auth-mode-sign-up`, `auth-email`, `auth-password`, `auth-password-confirmation`, `auth-submit-button`).
- Criação de livro, incremento `+10 págs` (`10 / 250 págs`), reinicialização completa do app (`stopApp`/`launchApp`) confirmando persistência.
- Criação de plano bíblico e marcação de capítulo (`bible-book-GEN`, `bible-chapter-1`), salvamento de mídia pelo catálogo sintético (`catalog-fixture.mjs`).
- Saída da conta, cadastro da segunda conta sintética e confirmação de isolamento (`Nenhum livro encontrado`).

### Execução Local Completa

```bash
# Regras do Firestore + todos os testes Go (unitários e integração) contra emuladores
FIRESTORE_EMULATOR_HOST=127.0.0.1:8081 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  npx --yes firebase-tools@15.24.0 emulators:exec \
  --only auth,firestore --project bookself-local --config infra/firebase/firebase.json \
  "node scripts/firestore-rules-smoke.mjs && (cd apps/api && go test -p 1 -race -count=1 ./...)"
```

---

## 3. Logs Sem Dados Pessoais e Diagnóstico em Falhas

- **API Go (`log/slog`)**: emite logs JSON estruturados compatíveis com Cloud Logging com `request_id`, rota de baixa cardinalidade, status e latência, omitindo e-mails, senhas, tokens Bearer e chaves de provedores (`redactSecret` em `internal/platform/config`). Testes automatizados (`account_emulator_test.go`, `firebase_auth_test.go`) verificam que logs não vazam e-mail, senha ou ID token.
- **Diagnósticos do Web Smoke**: em caso de falha no job `web-smoke`, [`scripts/web-smoke.mjs`](../scripts/web-smoke.mjs) salva captura de tela (`web-smoke-failure.png`) e resumo de erro (`web-smoke-error.txt`) com tokens `Bearer` e endereços de e-mail redigidos. O script do workflow sanitiza igualmente `api-smoke.log` e `web-smoke.log` antes de imprimir no console e publicar o artefato `web-smoke-diagnostics`.

---

## 4. Atualizações Automáticas e Triagem de Vulnerabilidades

### Dependabot (`.github/dependabot.yml`)

Configurado com varredura semanal (segundas-feiras) para os três ecossistemas do monorepo, utilizando prefixos de commit aceitos pelo `commitlint`:

- `npm` em `/` (`chore(repo)`)
- `gomod` em `/apps/api` (`chore(api)`)
- `github-actions` em `/` (`chore(repo)`)

### Relatórios e Scanners no CI / Segurança

- **JS/TS (`js-workspace`)**: `pnpm audit --audit-level critical` (bloqueante) e `pnpm audit --audit-level high` (informativo).
- **Go (`go-api`)**: `golangci-lint` (com `bodyclose`, `gosec`, `errorlint`, `noctx`, `nilerr`) e `govulncheck ./...` (informativo).
- **Análise estática e segredos (`.github/workflows/security.yml`)**: `CodeQL` (`go` e `javascript-typescript`) e `gitleaks`.
- **Container (`deploy-api.yml`)**: `trivy` antes da publicação da imagem no Artifact Registry.

### Triagem JS/TS (`pnpm audit`)

- `zod` foi migrado para **v4** (`^4.6.7`) em `@bookself/shared`, centralizando todos os schemas (removido de `apps/web/package.json`).
- Dependências transitivas de tooling/CLI do ecossistema Expo/Metro (ex.: `tar`, `image-size`, `decode-uri-component`) não são embarcadas no bundle runtime de produção e são acompanhadas via PRs semanais do Dependabot.
- `pnpm.overrides` na raiz mantém versões seguras compatíveis de `postcss` e `@grpc/grpc-js`.

### Triagem Go (`govulncheck ./...`)

A API Go utiliza **Go 1.26+** (`apps/api/go.mod`) com imagens Docker base atualizadas (`golang:1.27-alpine` e `distroless/static-debian12:nonroot`). Os módulos oficiais do Google Cloud/Firebase (`cloud.google.com/go/firestore`, `firebase.google.com/go/v4`, `golang.org/x/*`, `google.golang.org/grpc`) são mantidos atualizados via PRs semanais do Dependabot em `/apps/api`, sempre validados com `go test -p 1 -race ./...` contra emuladores.
