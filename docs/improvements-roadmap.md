# Especificação de Melhorias Propostas — Monorepo Bookself

> **Escopo analisado:** `apps/api` (Go 1.26), `apps/web` (Next.js 15 / React 19), `apps/mobile` (Expo 53 / React Native 0.79), `packages/shared`, `packages/api-client`, `packages/config`, `infra/`, `.github/workflows/`, `scripts/` e `docs/`.
> **Referência de código:** `main` (`27dc90b`).

---

## 1. Resumo Executivo

O monorepo **Bookself** apresenta uma base de engenharia madura e bem estruturada: arquitetura API-First com paridade 1:1 nas 70 rotas do contrato OpenAPI, isolamento estrito por `uid` via Firebase Auth + bloqueio total do SDK cliente nas regras do Firestore, excelente atenção ao Free Tier do GCP (plano bíblico em 1 documento, `stats/summary` em 1 leitura, coalescing no catálogo externo), tipagem TypeScript estrita (`0` usos de `any`), 24 suítes de testes em `@bookself/shared` (incluindo contraste WCAG 2.2 AA automatizado) e 45 suítes de testes em Go.

A auditoria integral identificou **40 melhorias concretas** classificadas em quatro níveis de prioridade — desde correções urgentes de perda silenciosa de dados, segurança e conformidade LGPD até otimizações de cota do Firestore, refatoração de arquivos monolíticos, fechamento de lacunas de paridade Mobile ↔ Web e sincronização de infraestrutura e documentação.

### Distribuição de Melhorias por Prioridade

| Prioridade       | Quantidade | Foco Principal                                                                                                                                                    | IDs                                                                                                                                    |
| :--------------- | :--------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| **P0 — Crítico** |     5      | Perda de dados (`rankSummary`), privacidade/LGPD no logout, spoofing de rate limit, CSV Injection, bugs nativos Mobile                                            | `MEL-01`, `MEL-02`, `MEL-07`, `MEL-08`, `MEL-29`                                                                                       |
| **P1 — Alto**    |     18     | Custos Firestore Free Tier, exportação LGPD, transações `family`, datas UTC, segurança HTTP/CSP, decomposição de estado, paridade Mobile, testes críticos e DevEx | `MEL-03`–`MEL-06`, `MEL-09`, `MEL-10`, `MEL-14`–`MEL-16`, `MEL-18`–`MEL-20`, `MEL-23`, `MEL-24`, `MEL-30`–`MEL-32`, `MEL-35`, `MEL-36` |
| **P2 — Médio**   |     15     | Hardening CI/CD/Docker, performance de bundle, duplicação Web/Mobile, quebra de god components, i18n, SEO/PWA, release Mobile, tooling e docs                     | `MEL-11`–`MEL-13`, `MEL-17`, `MEL-21`, `MEL-22`, `MEL-25`–`MEL-27`, `MEL-33`, `MEL-34`, `MEL-37`–`MEL-39`                              |
| **P3 — Baixo**   |     2      | Identidade visual residual (ícone legado / CSS) e ADRs históricos                                                                                                 | `MEL-28`, `MEL-40`                                                                                                                     |

### Indicadores Estruturais Observados

| Indicador                              | Situação Atual                                                                     | Meta Recomendada                                                                       |
| :------------------------------------- | :--------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| **Maiores arquivos de estado**         | `bookself-provider.tsx` (~5.700–6.000 L) e `bookself-context.tsx` (~5.400–5.700 L) | Stores/contextos por domínio + núcleo compartilhado (< 400 L/arquivo)                  |
| **Páginas/componentes > 1.000 linhas** | 20+ arquivos entre Web, Mobile e API                                               | Módulos focados (< 400–500 L) com lazy loading de modais pesados                       |
| **Cobertura de testes por pacote**     | `apps/api`: 45 · `shared`: 24 · `api-client`: 2 · `web`: 7 · `mobile`: 4           | Cobrir repositórios Firestore de `family`/`rankings`, reducers de sync e fluxos UI E2E |
| **First Load JS (Web)**                | Rotas principais entre `294 kB` e `342 kB`                                         | Reduzir em 25–40% via `next/dynamic` em modais, sheets e rankings                      |

### Sequenciamento Recomendado (Ondas de Execução)

```mermaid
flowchart LR
    O1["Onda 1 — P0 Urgente\nDados, Segurança & LGPD\n(MEL-01, 02, 07, 08, 29)"] --> O2["Onda 2 — P1 Estabilidade\nFree Tier, API & Bugs\n(MEL-03..06, 09, 10, 14..16, 20, 23, 24, 30, 35, 36)"]
    O2 --> O3["Onda 3 — Arquitetura & Paridade\nEstado, Mobile & CI/CD\n(MEL-11..13, 17..19, 21, 22, 31..34, 37, 38)"]
    O3 --> O4["Onda 4 — Polimento & Governança\nBundle, PWA, i18n & Docs\n(MEL-25..28, 39, 40)"]
```

---

## 2. Integridade de Dados, Consistência e Conformidade LGPD

### MEL-01 — Corrigir perda silenciosa de `rankSummary` nas transações de leitura

- **Prioridade:** P0 — Crítico | **Categoria:** Integridade de Dados (API Go) | **Esforço:** P | **Escopo:** `fix(api)`
- **Evidência:** [firestore_repository.go](../apps/api/internal/reading/firestore_repository.go#L67-L86), linhas [L421-L433](../apps/api/internal/reading/firestore_repository.go#L421-L433) (`CreateSession`) e [L540-L552](../apps/api/internal/reading/firestore_repository.go#L540-L552) (`DeleteSession`).
- **Diagnóstico e Impacto:** O pacote `reading` define uma cópia local de `fsBookDoc` que omite o campo `RankSummary` e grava o documento inteiro via `tx.Set(bookRef, bDoc)`. Sempre que um usuário registra ou reverte uma sessão de leitura em um livro rankeado, o campo `rankSummary` é apagado no Firestore — removendo os selos `#1` da estante e quebrando a limpeza/sincronização posterior em `books.Update` e `books.Delete`.
- **Especificação da Solução:**
  1. Substituir `tx.Set(bookRef, bDoc)` em `CreateSession` e `DeleteSession` por `tx.Update(bookRef, []firestore.Update{...})` alterando exclusivamente `status`, `details.totalPages`, `details.currentPage`, `startedAt`, `finishedAt` e `updatedAt`.
  2. Garantir no teste de integração com Firestore Emulator que o campo `rankSummary` (e quaisquer futuros campos de `mediaItems`) permanece intacto após criar e excluir sessões.
- **Critérios de Aceite:** Criar e excluir uma sessão de leitura em livro presente em ranking preserva integralmente `rankSummary` no Firestore; `go test -race ./...` verde com emuladores.

---

### MEL-02 — Limpar cache local no logout e expiração de sessão Web (LGPD)

- **Prioridade:** P0 — Crítico | **Categoria:** Privacidade / LGPD (Web) | **Esforço:** P | **Escopo:** `fix(web)`
- **Evidência:** [privacidade/page.tsx](../apps/web/src/app/privacidade/page.tsx#L69-L71), [auth-provider.tsx](../apps/web/src/lib/auth-provider.tsx#L304-L325) e [focus-timer-card.tsx](../apps/web/src/components/reading/focus-timer-card.tsx#L84).
- **Diagnóstico e Impacto:** A Política de Privacidade afirma explicitamente que a aplicação _"limpa esses dados ao sair ou excluir a conta"_. Porém, `logout()` e `reauthenticateExpiredSession()` não chamam `clearPersistedSession()`, deixando biblioteca completa, notas pessoais, planos bíblicos e fila offline no `localStorage`, além do estado do cronômetro no `sessionStorage` (`bookself.reading.focusTimer.v1`). Em computadores compartilhados, isso gera vazamento de dados pessoais e contradição direta com a política publicada.
- **Especificação da Solução:**
  1. Invocar `clearPersistedSession(window.localStorage, libraryKey, queueKey)` em `logout()` e `reauthenticateExpiredSession()` antes de zerar `user`/`devUid`.
  2. Limpar `bookself.reading.focusTimer.v1` do `sessionStorage` (e escopar a chave por `uid` enquanto a sessão estiver ativa).
  3. Caso se deseje manter cache local para reentrada rápida no mesmo dispositivo no futuro, exigir opt-in explícito e alinhar o texto de `/privacidade`.
- **Critérios de Aceite:** Após clicar em sair na Web, nenhuma chave `bookself:web:*:library`, `*:queue` ou `focusTimer` permanece em `localStorage`/`sessionStorage`; validar com teste unitário e no `web-smoke.mjs`.

---

### MEL-03 — Completar exportação `GET /v1/me/export` e limpeza de `DELETE /v1/me`

- **Prioridade:** P1 — Alto | **Categoria:** LGPD / Portabilidade (API Go) | **Esforço:** M | **Escopo:** `feat(api)`
- **Evidência:** [account.go](../apps/api/internal/users/account.go#L219-L250), [users/handler.go](../apps/api/internal/users/handler.go#L229-L379), [profile_store.go](../apps/api/internal/users/profile_store.go#L620-L632), [rankings/repository.go](../apps/api/internal/rankings/repository.go#L93).
- **Diagnóstico e Impacto:**
  1. `GET /v1/me/export` omite quatro domínios do usuário: **`bookQuotes`**, **`bibleNotes`**, **`rankings`** e **`family`** (membros e convites), tornando o backup/portabilidade LGPD incompleto.
  2. Em `DELETE /v1/me`: `knownUserSubcollections` não inclui `"rankings"`, `addDeletionCount` ignora contadores de 5 subcoleções, `rankings.MemoryRepository.PurgeUser` tem assinatura incompatível com `users.UserPurger` e não é conectado ao `MemoryAccountStore`, e repositórios em memória não limpam `r.idemp`.
- **Especificação da Solução:**
  1. Injetar leitores de `bookQuotes`, `bibleNotes`, `rankings` e `family` em `users.HandlerDeps` e adicioná-los ao `AccountExport` (atualizando `openapi.yaml`, `schema.ts` e `schemaVersion` para `"1.1.0"`).
  2. Incluir `"rankings"` em `knownUserSubcollections`, expandir `AccountDeletionCounts` (ou retornar mapa por coleção), alinhar `rankings.MemoryRepository.PurgeUser(uid string) int` e conectá-lo ao `MemoryAccountStore`, além de limpar `r.idemp` em todos os `PurgeUser`.
- **Critérios de Aceite:** `account_emulator_test.go` verifica que todos os domínios aparecem em `GET /v1/me/export` e são zerados em `DELETE /v1/me` (Firestore e Memory).

---

### MEL-04 — Corrigir transações e limite de convites pendentes no domínio `family`

- **Prioridade:** P1 — Alto | **Categoria:** Confiabilidade (API Go) | **Esforço:** P | **Escopo:** `fix(api)`
- **Evidência:** [family/firestore_repository.go](../apps/api/internal/family/firestore_repository.go#L299), [L376-L380](../apps/api/internal/family/firestore_repository.go#L376-L380), [L476-L487](../apps/api/internal/family/firestore_repository.go#L476-L487) e [L527-L531](../apps/api/internal/family/firestore_repository.go#L527-L531).
- **Diagnóstico e Impacto:**
  1. Em `RevokeInvite` e `AcceptInvite`, o código testa `if status.Code(err) != codes.NotFound` no retorno de `tx.Update(userInvRef, ...)`. No SDK Go do Firestore, `tx.Update` apenas enfileira a escrita; a falha `NotFound` só ocorre no commit, abortando a transação inteira com HTTP `500`.
  2. Em `CreateInvite`, `userInvitesCol(uid).Limit(50)` não filtra por `status == "pending"` nem ordena. Acima de 50 convites históricos, o limite `MaxPendingInvitesPerUser = 20` pode ser contornado e desperdiça até 50 leituras por criação.
- **Especificação da Solução:**
  1. Ler `userInvRef` com `tx.Get` antes de chamar `tx.Update` (ignorando apenas se `!snap.Exists()`).
  2. Filtrar a contagem de pendentes com `.Where("status", "==", "pending").Limit(MaxPendingInvitesPerUser + 1)`.
  3. Em `AcceptInvite`, usar `.Select()` (projeção vazia) ao contar membros ou manter contador transacional para reduzir tráfego.
- **Critérios de Aceite:** Nova suíte `apps/api/internal/family/firestore_repository_test.go` validando revogação/aceite mesmo sem espelho e enforcement exato do limite de 20 convites pendentes após 50+ convites expirados/revogados.

---

### MEL-05 — Fechar lacunas de consistência cruzada entre domínios na API Go

- **Prioridade:** P1 — Alto | **Categoria:** Consistência de Dados (API Go) | **Esforço:** M | **Escopo:** `fix(api)`
- **Evidência:** [reading/firestore_repository.go](../apps/api/internal/reading/firestore_repository.go#L462-L569), [users/reconcile.go](../apps/api/internal/users/reconcile.go#L34-L66), [reading/summary.go](../apps/api/internal/reading/summary.go#L130-L163), [books/firestore_repository.go](../apps/api/internal/books/firestore_repository.go#L535), [collections/firestore_repository.go](../apps/api/internal/collections/firestore_repository.go#L591-L670), [rankings/firestore_repository.go](../apps/api/internal/rankings/firestore_repository.go#L610-L635).
- **Diagnóstico e Impacto:**
  1. `reading.DeleteSession` não atualiza `stats/summary.reading` (deixando streak, janela de 7 dias e atividade recente desatualizados), e `reconcile-summaries` só reconcilia `books`, `media` e `bible` (ignorando `reading`).
  2. Sessões retroativas (`loggedDate < LastReadDate`) não reparam streaks em `ApplySessionToSummary`.
  3. Alterar um item rankeado de `completed` para outro status não o remove dos rankings (violando `ErrItemNotCompleted`).
  4. Em `books.Delete`, `onRankingDelete` roda após o commit; se `deleteQuotesForBook` falhar e o cliente retentar com a mesma `Idempotency-Key`, a limpeza do ranking é pulada.
  5. Alterar `displayName` em `PATCH /v1/me` não atualiza os documentos espelhados em `users/{peerUid}/familyMembers/{uid}`; arquivar uma coleção não revoga sua vitrine pública `sharedCollections/{shareId}`; `PromoteToAllTime` não valida se o item realmente pertence ao ranking do `sourceYear`.
- **Especificação da Solução:**
  1. Atualizar `stats/summary.reading` ao excluir sessão (recomputando janela recente limitada) e adicionar `ReadingReconciler` em `reconcile-summaries`.
  2. Propagar remoção de ranking quando um item deixa de ser `completed`, e mover a limpeza de `rankings` para antes do commit/idempotência ou torná-la reentrante.
  3. Ao atualizar `displayName`, atualizar os vínculos em `familyMembers` dos familiares (limitado a 30 docs); ao arquivar coleção com `shareId`, revogar ou ocultar a vitrine; em `PromoteToAllTime`, exigir presença no `sourceYear` dentro da transação.
- **Critérios de Aceite:** Testes de integração cobrindo reversão de sessão, `reconcile-summaries`, mudança de status de item rankeado, arquivamento de coleção compartilhada e promoção anual.

---

### MEL-06 — Eliminar bug de data UTC (`toISOString().slice(0, 10)`) na Web e no Mobile

- **Prioridade:** P1 — Alto | **Categoria:** Corretude / Fuso Horário (Web + Mobile + Shared) | **Esforço:** P | **Escopo:** `fix(shared)`
- **Evidência:**
  - Web: [bookself-provider.tsx](../apps/web/src/lib/bookself-provider.tsx#L258), [bible/page.tsx](../apps/web/src/app/bible/page.tsx#L253), [reading/page.tsx](../apps/web/src/app/reading/page.tsx#L189), [book-sessions-tab.tsx](../apps/web/src/components/books/book-sessions-tab.tsx#L44), [dashboard-resume.ts](../apps/web/src/lib/dashboard-resume.ts#L41).
  - Mobile: [bible.tsx](<../apps/mobile/app/(tabs)/bible.tsx#L178>), [reading.tsx](../apps/mobile/app/reading.tsx#L136), [bookself-context.tsx](../apps/mobile/src/lib/bookself-context.tsx#L132-L139) e [L5316, L5395](../apps/mobile/src/lib/bookself-context.tsx#L5316).
- **Diagnóstico e Impacto:** No fuso `America/Sao_Paulo` (`UTC-3`), entre **21:00 e 23:59**, `new Date().toISOString().slice(0, 10)` retorna o **dia seguinte**, gerando registros de leitura, limites de heatmap e sugestões bíblicas com data futura incorreta quando offline ou antes da resposta do servidor.
- **Especificação da Solução:**
  1. Mover [civil-date.ts](../apps/web/src/lib/civil-date.ts) (`toCivilDateIso`) para `packages/shared/src/civil-date.ts` com suporte opcional a fuso IANA (`Intl.DateTimeFormat('en-CA', { timeZone })`) e fallback local seguro.
  2. Substituir todas as 11 ocorrências na Web e Mobile por `toCivilDateIso()`.
  3. Adicionar regra ou teste estático impedindo `toISOString().slice(0, 10)` em código de produção.
- **Critérios de Aceite:** Testes unitários validando horários entre 21:00–23:59 em `America/Sao_Paulo`; zero ocorrências de `toISOString().slice(0, 10)` fora de testes.

---

## 3. Segurança, Privacidade e Hardening

### MEL-07 — Corrigir spoofing de `X-Forwarded-For` e proteção do rate limiter na API Go

- **Prioridade:** P0 — Crítico | **Categoria:** Segurança / DoS (API Go) | **Esforço:** P | **Escopo:** `fix(api)`
- **Evidência:** [ratelimit.go](../apps/api/internal/platform/httpapi/ratelimit.go#L108-L175) e [main.go](../apps/api/cmd/server/main.go#L364-L365).
- **Diagnóstico e Impacto:**
  1. `clientIP()` lê o **primeiro** (mais à esquerda) IP de `X-Forwarded-For`. Atrás do Cloud Run (Google Frontend), o cabeçalho enviado pelo cliente fica à esquerda e o IP real é anexado à direita. Qualquer atacante pode forjar IPs aleatórios em `GET /v1/shared/collections/{shareId}` para burlar o limite e despejar buckets de usuários legítimos do mapa compartilhado (`maxEntries = 4096`), acionando varredura `O(N)` sob mutex em cada requisição.
  2. O middleware `Auth(verifier)` executa **antes** do rate limiter em `/v1/`, deixando requisições não autenticadas ou com JWT inválido sem limite de taxa.
- **Especificação da Solução:**
  1. Ler o IP confiável **mais à direita** de `X-Forwarded-For` segundo `TRUSTED_PROXY_HOPS` configurável (padrão `1` no Cloud Run; `0` em dev direto).
  2. Separar os mapas de buckets por chave `ip:` e `uid:` (impedindo despejo cruzado) e trocar evicção `O(N)` por amostra/lote ou ring buffer.
  3. Aplicar um rate limiter grosso por IP na entrada de `/v1/` antes de `httpapi.Auth`.
- **Critérios de Aceite:** Testes unitários em `ratelimit_test.go` cobrindo cabeçalho `X-Forwarded-For: spoofed, real-ip`, isolamento entre buckets IP e UID, e bloqueio 429 em rajada pré-autenticação.

---

### MEL-08 — Neutralizar CSV Formula Injection (CWE-1236) na exportação de biblioteca

- **Prioridade:** P0 — Crítico | **Categoria:** Segurança (Shared / Web / Mobile) | **Esforço:** P | **Escopo:** `fix(shared)`
- **Evidência:** [account.ts](../packages/shared/src/account.ts#L425-L430), consumido em [account-data-tab.tsx](../apps/web/src/components/account/account-data-tab.tsx#L146-L149) e [account.tsx](<../apps/mobile/app/(tabs)/account.tsx#L649>).
- **Diagnóstico e Impacto:** `escapeCsvCell` não neutraliza células iniciadas por `=`, `+`, `-`, `@`, `\t` ou `\r`. Metadados importados de fontes externas/CSV/JSON que contenham payloads como `=HYPERLINK(...)` ou `=CMD|...` são exportados literalmente para um arquivo anunciado para abertura em Excel/Google Sheets.
- **Especificação da Solução:**
  1. Em `escapeCsvCell`, prefixar com apóstrofo (`'`) qualquer valor que case com `/^[\t\r ]*[=+\-@]/` antes de aplicar o encapsulamento por aspas.
  2. No parser de reimportação CSV, preservar compatibilidade com valores sanitizados se necessário.
- **Critérios de Aceite:** Testes unitários em `packages/shared/src/account.test.ts` garantindo neutralização para `=`, `+`, `-`, `@`, `\t=` e ` =SUM(1,1)`.

---

### MEL-09 — Adicionar CSP, HSTS, COOP e headers de segurança no Hosting e na API Go

- **Prioridade:** P1 — Alto | **Categoria:** Segurança Web & API | **Esforço:** P | **Escopo:** `feat(infra)`
- **Evidência:** [firebase.json](../infra/firebase/firebase.json#L11-L32), [middleware.go](../apps/api/internal/platform/httpapi/middleware.go#L232-L252) e [layout.tsx](../apps/web/src/app/layout.tsx#L105-L106).
- **Diagnóstico e Impacto:**
  1. `infra/firebase/firebase.json` não define `Content-Security-Policy` (CSP), `Strict-Transport-Security` (HSTS), `Cross-Origin-Opener-Policy` nem `Cache-Control: public, max-age=0, must-revalidate` para arquivos `.html` (arriscando HTML em cache referenciando chunks `_next/static` já removidos após deploy).
  2. A API Go não define `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` nem `Cache-Control: no-store` por padrão nas rotas autenticadas `/v1/*`; além disso, `Access-Control-Expose-Headers` omite `X-Request-ID` e `Vary: Origin` só é enviado quando a origem bate.
- **Especificação da Solução:**
  1. Em `infra/firebase/firebase.json`: configurar `Strict-Transport-Security`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Cache-Control` adequado para HTML vs `_next/static/**` e `Content-Security-Policy` (permitindo `self`, endpoints Firebase Auth/IdentityToolkit, origem da API Cloud Run, os 7 domínios de capa em `img-src`, `frame-ancestors 'none'`, `object-src 'none'`, com hash SHA-256 para o script inline de tema ou arquivo externo).
  2. Em `apps/api/internal/platform/httpapi/middleware.go`: adicionar `SecurityHeaders()`, incluir `X-Request-ID` em `Access-Control-Expose-Headers` e emitir `Vary: Origin` sempre que CORS não for `*`.
- **Critérios de Aceite:** Smoke test contra Firebase Hosting Emulator validando todos os headers; testes unitários do middleware CORS e `SecurityHeaders` na API Go.

---

### MEL-10 — Endurecer validação de IDs, URLs e respostas externas na API Go

- **Prioridade:** P1 — Alto | **Categoria:** Segurança / Resiliência (API Go) | **Esforço:** P | **Escopo:** `fix(api)`
- **Evidência:** [limits.go](../apps/api/internal/platform/httpapi/limits.go#L72-L103), [rankings/handler.go](../apps/api/internal/rankings/handler.go#L46-L175), [family/handler.go](../apps/api/internal/family/handler.go#L88), [google_books.go](../apps/api/internal/books/google_books.go#L349), [media_catalog_requests.go](../apps/api/internal/catalog/media_catalog_requests.go#L203) e [media_localize.go](../apps/api/internal/catalog/media_localize.go#L399-L416).
- **Diagnóstico e Impacto:**
  1. `ValidateResourceID` não rejeita IDs reservados do Firestore (`"."`, `".."`, `"__.*__"`), e `rankings`/`family` não aplicam `ValidateResourceID` (ex.: `mediaItemId: "a/b/c"` provoca erro interno `500` do Firestore em vez de `400`).
  2. Respostas JSON de provedores externos são decodificadas sem `io.LimitReader`, permitindo consumo excessivo de memória se um upstream retornar payload anômalo.
  3. `fetchWikidataTitles` ignora `providerSlots` e `providerCooldown`, e o singleflight de busca usa `context.Background()` descartando `request_id` nos logs.
  4. `ValidateHTTPURL` aceita `http://`, IPs privados/loopback e `userinfo@host` em `coverUrl`, que podem ser refletidos em vitrines públicas.
- **Especificação da Solução:**
  1. Rejeitar `"."`, `".."` e `__.*__` em `ValidateResourceID` e aplicar em todos os parâmetros de `rankings` e `family`.
  2. Envolver `resp.Body` de todos os clientes externos com `io.LimitReader(resp.Body, 4<<20)`, rotear Wikidata por `fetchProviderJSON` e usar `context.WithoutCancel(ctx)` para preservar `request_id`.
  3. Restringir `ValidateHTTPURL` a `https://` sem `userinfo`, loopback ou IPs privados (mantendo eventual exceção apenas em testes locais se necessário).
- **Critérios de Aceite:** Testes unitários rejeitando IDs reservados/com barra (`400`), respostas > 4 MiB truncadas com erro controlado e URLs inseguras rejeitadas.

---

### MEL-11 — Aprimorar observabilidade, `Recover`, `/ready` e timeouts do servidor HTTP

- **Prioridade:** P2 — Médio | **Categoria:** Confiabilidade / SRE (API Go) | **Esforço:** P | **Escopo:** `refactor(api)`
- **Evidência:** [middleware.go](../apps/api/internal/platform/httpapi/middleware.go#L255-L305), [readiness.go](../apps/api/cmd/server/readiness.go#L26-L53) e [main.go](../apps/api/cmd/server/main.go#L494-L530).
- **Diagnóstico e Impacto:**
  1. `statusRecorder` não implementa `Unwrap()`; `Logging` duplica roteamento via `mux.Handler(r)` em vez de usar `r.Pattern` (Go 1.22+) e loga com contexto sem `request_id`; `Recover` omite `debug.Stack()` e tenta `WriteError` mesmo após resposta parcialmente escrita.
  2. `/ready` segura `mu.Lock()` durante a chamada de rede de até 800 ms e mantém cache negativo por **60 segundos** após um soluço transitório.
  3. `WriteTimeout: 15s` pode interromper `GET /v1/me/export` ou `DELETE /v1/me` em contas volumosas; `os.Exit(1)` no shutdown ignora `defer cleanup()`.
- **Especificação da Solução:**
  1. Implementar `Unwrap()` e flag `written` no `statusRecorder`, usar `r.Pattern` após `ServeHTTP`, propagar `request_id` no contexto de log e registrar stack trace sanitizado no `Recover`.
  2. Liberar o mutex durante a sonda em `readiness.go` (ou usar `singleflight`) e separar TTL positivo (`60s`) de TTL negativo (`5s`).
  3. Elevar `WriteTimeout` para `30s`–`45s` (alinhado ao `timeoutSeconds: 30` do Cloud Run) e mover `main()` para `run() error` garantindo execução do `defer cleanup()`.
- **Critérios de Aceite:** Testes de middleware (`middleware_test.go`) e `readiness_test.go` validando concorrência, TTL negativo curto e captura de stack trace em panic.

---

### MEL-12 — Hardening de supply chain nos workflows CI/CD e Dockerfiles

- **Prioridade:** P2 — Médio | **Categoria:** Segurança DevSecOps | **Esforço:** M | **Escopo:** `ci(repo)`
- **Evidência:** [ci.yml](../.github/workflows/ci.yml#L22-L206), [deploy-api.yml](../.github/workflows/deploy-api.yml#L35-L51), [deploy-firebase.yml](../.github/workflows/deploy-firebase.yml#L22-L48), [android-smoke.yml](../.github/workflows/android-smoke.yml#L95-L97), [apps/web/Dockerfile](../apps/web/Dockerfile#L41-L53), [apps/api/Dockerfile.dev](../apps/api/Dockerfile.dev#L6), [Dockerfile.emulators](../infra/firebase/Dockerfile.emulators#L1-L4) e [dependabot.yml](../.github/dependabot.yml).
- **Diagnóstico e Impacto:**
  1. Diversas GitHub Actions em `ci.yml`, `deploy-api.yml`, `deploy-firebase.yml` e `android-smoke.yml` usam tags mutáveis (`@v6`, `@v7`, `@v3`) em vez de SHA imutável e omitem `persist-credentials: false`; `android-smoke.yml` baixa e executa `install-maestro.sh` via `curl | bash` sem verificação de checksum.
  2. Não há SAST (`CodeQL`), scanner de segredos (`gitleaks`), scanner de imagem (`trivy`) nem bloqueio de CI para vulnerabilidades `critical` no `pnpm audit`.
  3. `apps/web/Dockerfile` executa o estágio `runner` como `root`, imagens Docker misturam `node:22-alpine` com Node 24 do CI e `air@latest`/`firebase-tools` não estão pinados.
- **Especificação da Solução:**
  1. Pinar todas as Actions por SHA de 40 caracteres, adicionar `persist-credentials: false` em todos os checkouts e baixar o release versionado do Maestro com validação SHA-256.
  2. Adicionar workflow de `CodeQL` (Go + JS/TS) + `gitleaks`, rodar `trivy image` antes de `docker push` em `deploy-api.yml`, tornar `pnpm audit --audit-level critical` bloqueante e incluir ecossistema `docker` no `dependabot.yml`.
  3. Adicionar `USER node` em `apps/web/Dockerfile`, padronizar `node:24-alpine` e pinar `air`, `openjdk21-jre-headless` e `firebase-tools@15.24.0`.
- **Critérios de Aceite:** Workflows passando no CI sem ações por tag mutável; `docker inspect` confirmando usuário não-root em todas as imagens de produção.

---

### MEL-13 — Atualizar páginas legais (`/privacidade` e `/termos`) com escopo atual e LGPD

- **Prioridade:** P2 — Médio | **Categoria:** Compliance / Produto (Web) | **Esforço:** P | **Escopo:** `docs(web)`
- **Evidência:** [privacidade/page.tsx](../apps/web/src/app/privacidade/page.tsx#L38-L74) e [termos/page.tsx](../apps/web/src/app/termos/page.tsx#L32).
- **Diagnóstico e Impacto:** As páginas legais mencionam `"músicas"` e `"iTunes"` (inexistentes na Web atual), omitem o compartilhamento de dados nas funcionalidades **Família** e **Vitrine pública**, e não informam data de vigência nem canal de contato do controlador/encarregado (LGPD Art. 41).
- **Especificação da Solução:** Atualizar os textos de `/privacidade` e `/termos` (e os resumos correspondentes no Mobile) detalhando o modelo de visibilidade de `Família`, snapshots anônimos de `Vitrine`, limpeza efetiva de cache (após `MEL-02`), data da última atualização e canal de contato para direitos do titular.
- **Critérios de Aceite:** Revisão textual alinhada 1:1 às funcionalidades ativas e validada em Desktop e Mobile.

---

## 4. Otimização de Custos e Cotas do Firestore Always Free

### MEL-14 — Limitar varreduras históricas em `reading.GetSummary`

- **Prioridade:** P1 — Alto | **Categoria:** Performance / Free Tier (API Go) | **Esforço:** M | **Escopo:** `perf(api)`
- **Evidência:** [reading/firestore_repository.go](../apps/api/internal/reading/firestore_repository.go#L595-L647).
- **Diagnóstico e Impacto:** `GetSummary` não define `.Limit()` e amplia o intervalo `[minDate, maxDate]` para englobar a janela da meta ativa (`today`). Consultar um intervalo antigo (ex.: `?from=2021-01-01&to=2021-01-07`) com uma meta ativa em 2026 faz a API varrer **todo o histórico de sessões de múltiplos anos** em uma única requisição; além disso, quando `bookId` é fornecido, o filtro `mediaItemId` não é empurrado ao Firestore.
- **Especificação da Solução:**
  1. Quando a janela da meta (`[gStart, gEnd]`) não se sobrepuser ao período solicitado + período anterior de comparação, executar **duas queries estreitas e independentes** em vez de uma única query abrangendo anos intermediários.
  2. Aplicar `.Where("mediaItemId", "==", bookID)` na query do período quando `bookId` for especificado (índice composto `(mediaItemId ASC, loggedDate DESC, createdAt DESC)` já existe em `firestore.indexes.json`).
  3. Estabelecer um teto defensivo de intervalo/documentos e considerar rollups mensais se o volume por usuário crescer.
- **Critérios de Aceite:** Teste com Firestore Emulator demonstrando leitura restrita às janelas solicitadas (sem varrer anos intermediários) quando `from`/`to` for antigo.

---

### MEL-15 — Redesenhar atualização de `rankSummary` para evitar explosão de escritas em `rankings`

- **Prioridade:** P1 — Alto | **Categoria:** Performance / Free Tier (API Go) | **Esforço:** M | **Escopo:** `perf(api)`
- **Evidência:** [rankings/model.go](../apps/api/internal/rankings/model.go#L25) e [rankings/firestore_repository.go](../apps/api/internal/rankings/firestore_repository.go#L264-L289) ([L577-L588](../apps/api/internal/rankings/firestore_repository.go#L577-L588), [L736-L785](../apps/api/internal/rankings/firestore_repository.go#L736-L785)).
- **Diagnóstico e Impacto:** Cada ranking comporta até `MaxRankingItems = 400` itens e sincroniza a posição numérica exata (`rankSummary`) em cada `mediaItems` deslocado dentro da mesma transação. Inserir um item em `#1` ou reordenar uma lista cheia custa até **401 leituras + 402 escritas** (~2% de toda a cota diária de 20k escritas do Free Tier em um único clique) e tangencia o teto rígido de 500 escritas por transação do Firestore.
- **Especificação da Solução:**
  - **Opção recomendada (custo O(1)):** Remover a sincronização de posições numéricas em `mediaItems.rankSummary` durante reordenações (armazenando no máximo `rankedIn: string[]` ao adicionar/remover, ou resolvendo badges `#1 · 2026` no cliente a partir de um resumo leve `GET /v1/rankings/index` / cache dos documentos de ranking, que são poucos e pequenos). Uma reordenação cai de **402 escritas para 1 escrita**.
  - **Alternativa caso se mantenha `rankSummary`:** Reduzir `MaxRankingItems` para `50`–`100` (adequado a "Top do Ano / Top da Vida") para manter transações enxutas e previsíveis.
- **Critérios de Aceite:** Reordenar um ranking completo consome custo constante (`1` escrita no documento do ranking) ou dentro de orçamento rígido validado em teste de emulador.

---

### MEL-16 — Provisionar TTL no Firestore e validar expiração de `idempotencyKeys` e `familyInvites`

- **Prioridade:** P1 — Alto | **Categoria:** Higiene de Dados / Free Tier (API Go + Infra) | **Esforço:** P | **Escopo:** `fix(infra)`
- **Evidência:** [idempotency.go](../apps/api/internal/platform/idempotency/idempotency.go#L28-L63), [L132-L149](../apps/api/internal/platform/idempotency/idempotency.go#L132-L149), [firestore.indexes.json](../infra/firebase/firestore.indexes.json#L189-L191) e [setup-gcp.ps1](../infra/scripts/setup-gcp.ps1).
- **Diagnóstico e Impacto:** Apesar de `docs/data-model.md` documentar TTL de 24 h para `idempotencyKeys`, **nenhuma política de TTL está declarada** em `firestore.indexes.json` ou `setup-gcp.ps1`, causando crescimento infinito de documentos e armazenamento. Além disso, `CheckSnapshot` e `MemoryStore.Get` nunca verificam `now.After(rec.ExpiresAt)` (mesmo com TTL ativo no Firestore, a deleção assíncrona pode levar até 24–72 h).
- **Especificação da Solução:**
  1. Declarar `fieldOverrides` com `"ttl": true` para `idempotencyKeys.expiresAt` (e avaliar para `familyInvites.expiresAt` após auditoria de histórico) em `infra/firebase/firestore.indexes.json` e no script `setup-gcp.ps1`.
  2. Verificar `!rec.ExpiresAt.IsZero() && now.After(rec.ExpiresAt)` em `CheckSnapshot` e `MemoryStore.Get`, tratando registros expirados como inexistentes e limpando entradas expiradas no `MemoryStore`.
- **Critérios de Aceite:** Testes unitários validando expiração lógica após 24 h em `idempotency_test.go`; `firebase deploy --only firestore:indexes` aceita o manifesto de TTL.

---

### MEL-17 — Eliminar carregamentos ávidos desnecessários nas telas `/collections` e `/reading`

- **Prioridade:** P2 — Médio | **Categoria:** Performance / Free Tier (Web) | **Esforço:** P | **Escopo:** `perf(web)`
- **Evidência:** [collections/page.tsx](../apps/web/src/app/collections/page.tsx#L138-L140) e [reading/page.tsx](../apps/web/src/app/reading/page.tsx#L167-L178).
- **Diagnóstico e Impacto:**
  1. `/collections` dispara `ensureBooksLoaded()` e `ensureMediaLoaded()` logo no mount, mesmo que o usuário apenas visualize suas coleções sem abrir o modal de adicionar itens.
  2. `/reading` dispara até 7 chamadas simultâneas no mount (`books`, `sessions`, `summary`, `heatmap`, `dashboard`, `plans`, `activity`), ampliando latência inicial e leituras no Firestore.
- **Especificação da Solução:**
  1. Adiar `ensureBooksLoaded()` e `ensureMediaLoaded()` em `/collections` para o momento em que `showAddPicker` for aberto.
  2. Em `/reading`, carregar planos/atividade bíblica sob demanda (apenas se o usuário tiver plano ativo em `dashboardSummary.bible.activePlanId`) e evitar recarregar `books` se não for abrir o modal de nova sessão ou se o resumo já bastar.
- **Critérios de Aceite:** Redução comprovada no número de chamadas HTTP ao abrir `/collections` (de 3 para 1) e `/reading` (redução de chamadas não usadas no primeiro paint).

---

## 5. Arquitetura Frontend, Estado Compartilhado e Contrato API

### MEL-18 — Decompor os provedores monolíticos (`bookself-provider.tsx` e `bookself-context.tsx`)

- **Prioridade:** P1 — Alto | **Categoria:** Arquitetura / Performance (Web + Mobile + Shared) | **Esforço:** G | **Escopo:** `refactor(repo)`
- **Evidência:** [bookself-provider.tsx](../apps/web/src/lib/bookself-provider.tsx#L667) (~5.700–6.000 linhas, ~130 dependências no `useMemo`) e [bookself-context.tsx](../apps/mobile/src/lib/bookself-context.tsx#L447-L628) (~5.400–5.700 linhas).
- **Diagnóstico e Impacto:** Mais de **11.000 linhas** de lógica quase idêntica vivem em dois arquivos monolíticos gigantes. Qualquer alteração de estado (digitar um filtro, alternar um capítulo, atualizar `savingKeys`) gera uma nova referência de contexto e provoca re-renderização global em todos os consumidores montados, além de tornar manutenção e testes extremamente custosos.
- **Especificação da Solução:**
  1. Extrair reducers puros, lógica de fila offline, invalidadores de domínio e merges otimistas para um novo pacote interno (ex.: `packages/client-core` ou submódulos em `packages/shared`) usando injeção de adaptador de storage (`localStorage` vs `AsyncStorage`).
  2. Dividir o estado na Web e no Mobile em stores/contextos focados por domínio (`SyncStore`, `DashboardStore`, `BooksStore`, `MediaStore`, `BibleStore`, `CollectionsStore`, `ReadingStore`), separando estado reativo de callbacks estáveis (ou adotando `zustand` / `useSyncExternalStore` com seletores granulares).
- **Critérios de Aceite:** Eliminação de re-renders cruzados entre domínios; redução dos provedores raiz para arquivos finos de composição; cobertura unitária sobre todos os reducers extraídos.

---

### MEL-19 — Corrigir cache offline, persistência e ciclo de vida de requisições (Web e Mobile)

- **Prioridade:** P1 — Alto | **Categoria:** Confiabilidade / Estado (Web + Mobile) | **Esforço:** M | **Escopo:** `fix(repo)`
- **Evidência:**
  - Cache sobrescrito por filtros (Web): [bookself-provider.tsx](../apps/web/src/lib/bookself-provider.tsx#L1750-L1755), [L1855-L1860](../apps/web/src/lib/bookself-provider.tsx#L1855-L1860).
  - `setState` dentro de updaters (violação React 19 Strict Mode): [bookself-provider.tsx](../apps/web/src/lib/bookself-provider.tsx#L2627-L2667), [L2722-L2740](../apps/web/src/lib/bookself-provider.tsx#L2722-L2740).
  - Escritas sem debounce de snapshot completo no `AsyncStorage` (Mobile): [bookself-context.tsx](../apps/mobile/src/lib/bookself-context.tsx#L889-L892).
  - Ausência de `AbortController`, race conditions e desconexão do estado `401`: [family/page.tsx](../apps/web/src/app/family/page.tsx#L125-L190), [member-detail-view.tsx](../apps/web/src/components/family/member-detail-view.tsx#L74-L146), [ranking-view.tsx](../apps/web/src/components/rankings/ranking-view.tsx#L133-L168), [vitrine-showcase-client.tsx](../apps/web/src/components/collections/vitrine-showcase-client.tsx#L78-L115), [bookself-context.tsx](../apps/mobile/src/lib/bookself-context.tsx) e [family.tsx](../apps/mobile/app/family.tsx).
- **Diagnóstico e Impacto:** Buscar por um termo sem resultados substitui `state.books` por `[]` e, 250 ms depois, sobrescreve o cache offline no `localStorage`. No Mobile, cada mutação serializa síncronamente todo o estado no `AsyncStorage` (risco de travamento de JS e limite de 6 MB do `CursorWindow` no Android). Telas como `RankingView` e `Family` não cancelam requisições obsoletas (race condition ao alternar anos/membros) e ignoram expiração `401`.
- **Especificação da Solução:**
  1. Separar catálogo canônico em cache (`entitiesById`/snapshot sem filtro) das fatias filtradas de visualização, persistindo apenas o estado canônico.
  2. Mover resets de paginação/erro para fora dos updaters de `setState` (usando `useReducer` ou ref).
  3. No Mobile, aplicar debounce (300–500 ms), fila sequencial de escrita e particionamento de chaves no `AsyncStorage` por domínio (`:books`, `:media`, `:bible`, `:reading`, `:collections`).
  4. Passar `AbortSignal` em todas as chamadas `useEffect` (Web e Mobile), adicionar botões de "Tentar novamente" nos alertas de erro (ex.: `MemberDetailView`) e centralizar detecção de `401` em um cliente HTTP único.
- **Critérios de Aceite:** Filtrar por termo inexistente e ficar offline mantém a biblioteca completa em cache; troca rápida de ano em `RankingView` nunca exibe dados do ano anterior; testes unitários verdes.

---

### MEL-20 — Alinhar contrato OpenAPI, schemas Zod e ergonomia de `@bookself/api-client`

- **Prioridade:** P1 — Alto | **Categoria:** Contrato API-First (API + Shared + Client) | **Esforço:** M | **Escopo:** `fix(api-client)`
- **Evidência:** [openapi.yaml](../apps/api/openapi/openapi.yaml#L4372-L4429) (`MediaItem.quotesCount`), [catalog/media.go](../apps/api/internal/catalog/media.go#L138-L154), [client.ts](../packages/api-client/src/client.ts#L1-L33), [media-catalog.ts](../packages/api-client/src/media-catalog.ts#L273), [schemas.ts](../packages/shared/src/schemas.ts#L85-L110), [family.ts](../packages/shared/src/family.ts#L96-L125) e [rankings.ts](../packages/shared/src/rankings.ts#L243-L265).
- **Diagnóstico e Impacto:**
  1. `openapi.yaml` e `schema.ts` declaram `MediaItem.quotesCount` como campo **obrigatório**, mas `catalog.MediaItem` em Go não possui esse campo (sempre `undefined` em runtime).
  2. `DELETE /v1/me` declara `Idempotency-Key` e `409` no OpenAPI sem suporte no Go; `openapi.yaml` omite respostas `500`/`default` em todas as 70 rotas e `400` em 4 rotas de `family`; `ReorderRankingRequest` permite `maxItems: 1000` vs `400` no Go; `PromoteRankingEntryRequest.note` não é `nullable` no OpenAPI.
  3. 10 schemas Zod em `packages/shared` omitem `.strict()` (divergindo de `DisallowUnknownFields` no Go), `family.ts` omite `.nullable()` em `relationshipLabel`, e `colorTheme` não existe em `UserPreferences` (impedindo sincronizar a paleta escolhida entre Web e Mobile).
  4. `@bookself/api-client` não possui retry automático de `401` (com `forceRefresh: true`), não tem timeout padrão, não trata `Retry-After` (`429`/`503`) e descarta o status HTTP em `media-catalog.ts` (transformando `401`/`429` em erro genérico).
- **Especificação da Solução:**
  1. Corrigir as divergências em `openapi.yaml`, adicionar `colorTheme` opcional a `UserPreferences` (API Go + OpenAPI + Zod) e regenerar `packages/api-client/src/generated/schema.ts`.
  2. Adicionar `.strict()` e `.nullable()` nos schemas Zod faltantes e remover o non-null assertion `data.pagesDelta!` em `schemas.ts:461` e o legado `.max(4)` em `allowedTypes`.
  3. Evoluir `createBookselfClient` com middleware `onResponse` para retry único em `401` com refresh forçado de token, timeout configurável (`AbortSignal.timeout`), classe tipada `BookselfApiError` (preservando status/código/requestId) e backoff respeitando `Retry-After` em requisições idempotentes/`GET`.
- **Critérios de Aceite:** `pnpm api:generate && git diff --exit-code` limpo; testes unitários em `packages/api-client` cobrindo retry 401, timeout, `429 Retry-After` e preservação de erro tipado.

---

### MEL-21 — Consolidar código duplicado entre Web, Mobile e domínios Go

- **Prioridade:** P2 — Médio | **Categoria:** Manutenibilidade (Monorepo) | **Esforço:** M | **Escopo:** `refactor(shared)`
- **Evidência:**
  - `google-books.ts` 98% idêntico em [apps/web/src/lib/google-books.ts](../apps/web/src/lib/google-books.ts) e [apps/mobile/src/lib/google-books.ts](../apps/mobile/src/lib/google-books.ts).
  - `book-csv.ts` (Web) vs `parseMobileCsvBooks` simplificado em [account.tsx](<../apps/mobile/app/(tabs)/account.tsx#L87-L132>).
  - `STATUS_LABELS` duplicado em 13 arquivos; `FORMAT_LABELS`, `import-runner.ts` e formatadores de data duplicados entre Web e Mobile.
  - Na API Go: `fsBookDoc` duplicado 3 vezes (`books`, `collections`, `reading`), lógica de decremento de coleções duplicada entre `books` e `catalog`, e método morto `UpdateTimezone` em [users/handler.go](../apps/api/internal/users/handler.go#L146-L148).
- **Especificação da Solução:**
  1. Mover busca cacheada do Google Books para `packages/api-client/src/books-search.ts`.
  2. Mover `book-csv.ts`, `import-runner.ts`, `STATUS_LABELS`, `FORMAT_LABELS`, `MEDIA_TYPE_LABELS` e formatadores de data para `packages/shared`.
  3. Na API Go, criar pacote interno compartilhado (ex.: `internal/mediaitem` ou `internal/platform/firestoreutil`) para constantes de campos/structs comuns e helpers de paginação/coleção; remover `UpdateTimezone` morto e avaliar redução da manutenção dupla de ~4.700 linhas de repositórios `Memory` (usando Firestore Emulator nos testes sempre que viável).
- **Critérios de Aceite:** Redução mensurável de duplicação sem quebra de imports; Mobile passa a herdar validação de ISBN-10/13 e deduplicação do CSV compartilhado.

---

### MEL-22 — Modularizar páginas e componentes extensos (> 1.000 linhas)

- **Prioridade:** P2 — Médio | **Categoria:** Manutenibilidade (Web + Mobile + API) | **Esforço:** G | **Escopo:** `refactor(repo)`
- **Evidência:**
  - Web: [bible/page.tsx](../apps/web/src/app/bible/page.tsx) (2.514 L), [media/page.tsx](../apps/web/src/app/media/page.tsx) (1.802 L), [collections/page.tsx](../apps/web/src/app/collections/page.tsx) (1.676 L), [book-detail-sheet.tsx](../apps/web/src/components/books/book-detail-sheet.tsx) (1.387 L), [library-json-import.tsx](../apps/web/src/components/import/library-json-import.tsx) (1.348 L), [reading/page.tsx](../apps/web/src/app/reading/page.tsx) (1.188 L), [ranking-view.tsx](../apps/web/src/components/rankings/ranking-view.tsx) (1.058 L), [family/page.tsx](../apps/web/src/app/family/page.tsx) (1.019 L).
  - Mobile: [bible.tsx](<../apps/mobile/app/(tabs)/bible.tsx>) (1.822 L), [account.tsx](<../apps/mobile/app/(tabs)/account.tsx>) (1.778 L), [mobile-json-import-sheet.tsx](../apps/mobile/src/components/mobile-json-import-sheet.tsx) (1.341 L), [collection/\[id\].tsx](../apps/mobile/app/collection/%5Bid%5D.tsx) (1.175 L), [media.tsx](<../apps/mobile/app/(tabs)/media.tsx>) (1.155 L), [family.tsx](../apps/mobile/app/family.tsx) (1.024 L).
  - API Go: [bible/firestore_repository.go](../apps/api/internal/bible/firestore_repository.go) (1.575 L), [collections/firestore_repository.go](../apps/api/internal/collections/firestore_repository.go) (1.310 L), [catalog/media_search.go](../apps/api/internal/catalog/media_search.go) (1.301 L).
- **Especificação da Solução:** Fatiar progressivamente cada tela/repositório por subdomínio de UI/negócio (ex.: dividir `apps/mobile/app/(tabs)/account.tsx` em 5 abas espelhando `apps/web/src/components/account/*`; extrair `BibleBookList`, `BibleChapterGrid`, `BibleNotesPanel`, `BibleScheduleDialog` e `BibleHistoryCard`; separar `media_search.go` por provedor: TMDB, Cinemeta, IMDb, iTunes, TVMaze).
- **Critérios de Aceite:** Nenhum componente de página ou repositório ultrapassando ~600 linhas após a refatoração gradual; todos os testes e contratos de `testID` preservados.

---

## 6. Performance Web, UX, Acessibilidade e i18n

### MEL-23 — Corrigir regressões visuais e de interação identificadas na Web

- **Prioridade:** P1 — Alto | **Categoria:** Qualidade de UI / Corretude (Web) | **Esforço:** P | **Escopo:** `fix(web)`
- **Evidência:**
  - Flash de tema (FOWT) de 1 frame: [theme-provider.tsx](../apps/web/src/lib/theme-provider.tsx#L113-L169) (efeitos rodam antes da hidratação do estado, removendo `.dark` e `data-theme` aplicados por `THEME_INIT_SCRIPT`).
  - Duplo `DialogPortal` / `DialogOverlay`: [media-detail-shell.tsx](../apps/web/src/components/media-detail-shell.tsx#L46-L48) + [dialog.tsx](../apps/web/src/components/ui/dialog.tsx#L40-L44) (renderiza 2 backdrops `backdrop-blur-sm` empilhados).
  - Vazamento de estado entre membros de Família: [family/page.tsx](../apps/web/src/app/family/page.tsx#L457) não passa `key={selectedMember.memberUid}` em `<MemberDetailView>`.
  - Bugs em `RankingView`: [ranking-view.tsx](../apps/web/src/components/rankings/ranking-view.tsx#L860) fixa `type="movie"` para séries; [L944-L985](../apps/web/src/components/rankings/ranking-view.tsx#L944-L985) exclui item e nota do ranking sem `ConfirmDialog`.
  - Contagem inconsistente na Vitrine truncada: [vitrine-showcase-client.tsx](../apps/web/src/components/collections/vitrine-showcase-client.tsx#L254-L255).
  - Avatar Google sem `referrerPolicy="no-referrer"`: [account/page.tsx](../apps/web/src/app/account/page.tsx#L322).
- **Especificação da Solução:** Proteger efeitos de DOM do `ThemeProvider` com `mountedRef`, remover o `DialogPortal`/`DialogOverlay` externo redundante em `DetailSheetFrame`, adicionar `key={selectedMember.memberUid}` em `MemberDetailView`, adicionar confirmação destrutiva (`ConfirmDialog`) + `type={mediaType}` em `RankingView`, padronizar contagens na Vitrine e incluir `referrerPolicy="no-referrer"` no avatar.
- **Critérios de Aceite:** Validação visual em Desktop (`1440×900`) e Mobile (`390×844`), temas Claro e Escuro, sem FOWT ao recarregar página em modo escuro e sem backdrop duplo.

---

### MEL-24 — Corrigir acessibilidade crítica Web (`ConsistencyHeatmap`, `Tabs` Radix e alvos de toque)

- **Prioridade:** P1 — Alto | **Categoria:** Acessibilidade WCAG 2.2 AA (Web) | **Esforço:** M | **Escopo:** `fix(web)`
- **Evidência:** [consistency-heatmap.tsx](../apps/web/src/components/reading/consistency-heatmap.tsx#L100-L153), [tabs.tsx](../apps/web/src/components/ui/tabs.tsx#L1-L147), [ranking-view.tsx](../apps/web/src/components/rankings/ranking-view.tsx#L944-L985) e [textarea.tsx](../apps/web/src/components/ui/textarea.tsx#L11).
- **Diagnóstico e Impacto:**
  1. `ConsistencyHeatmap` usa `role="grid"` sem filhos `role="row"`/`role="gridcell"` e cria até **365 botões sequenciais com `tabIndex={0}`**, gerando uma armadilha de teclado (365 pressionamentos de `Tab` para atravessar o gráfico).
  2. `components/ui/tabs.tsx` é uma implementação manual ad-hoc (contrariando a política `shadcn/ui` baseada em Radix do `AGENTS.md`) e aplica `focus-visible:outline-none` em `TabsContent` com `tabIndex={0}`, ocultando o foco do teclado.
  3. Os 4 botões de ação de cada item em `RankingView` têm `h-8 w-8` (`32×32px`), abaixo do padrão mobile (`>= 40–44px` / `min-h-9`).
  4. `Textarea` diverge visualmente de `Input`/`SelectTrigger` (`bg-background shadow-sm` vs `bg-card` flat).
- **Especificação da Solução:**
  1. Implementar _roving `tabIndex`_ (apenas 1 célula na sequência de `Tab`, navegação por setas) e estrutura semântica `role="row"` + `role="gridcell"` em `ConsistencyHeatmap`.
  2. Instalar `@radix-ui/react-tabs` e migrar `components/ui/tabs.tsx` para o padrão oficial `shadcn/ui`, com `focus-visible:ring-2 focus-visible:ring-ring`.
  3. Elevar botões de `RankingView` para `min-h-10 min-w-10` em mobile (`sm:h-9 sm:w-9`) e alinhar estilo de `Textarea` com `Input`.
- **Critérios de Aceite:** Navegação integral por teclado (`Tab`, setas, `Enter`, `Escape`) nas telas `/reading`, `/books` e `/media`; `a11y-audit.test.ts` e build verdes.

---

### MEL-25 — Otimizar bundle Web (First Load JS) e eliminar remounts de página por `key`

- **Prioridade:** P2 — Médio | **Categoria:** Performance Web | **Esforço:** M | **Escopo:** `perf(web)`
- **Evidência:** [books/page.tsx](../apps/web/src/app/books/page.tsx#L36-L40) ([L119](../apps/web/src/app/books/page.tsx#L119)), [media/page.tsx](../apps/web/src/app/media/page.tsx#L53-L58) ([L244](../apps/web/src/app/media/page.tsx#L244)), [bible/page.tsx](../apps/web/src/app/bible/page.tsx#L189), [reading/page.tsx](../apps/web/src/app/reading/page.tsx#L40-L44) ([L125](../apps/web/src/app/reading/page.tsx#L125)) e [bookself-provider.tsx](../apps/web/src/lib/bookself-provider.tsx#L721).
- **Diagnóstico e Impacto:**
  1. Modais e views condicionais pesados (`BookDetailSheet` 1.387 L, `AddBookDialog`, `MediaDetailSheet` 949 L, `AddMediaDialog`, `RankingView` 1.058 L, `FocusTimerCard`, `ReadingGoalDialog`) são importados estaticamente, elevando o First Load JS para **298–342 kB**.
  2. Usar `key={JSON.stringify([...queryParams])}` nos componentes raiz destrói e remonta toda a árvore da página ao mudar qualquer query string (`?book=`, `?mode=`, `?new=1`), perdendo scroll e redisparando efeitos.
  3. `hydrated` inicializado como `false` em `BookselfProvider` exibe um frame de skeleton mesmo após o `WebAuthGate` já estar no cliente.
- **Especificação da Solução:**
  1. Converter diálogos, sheets e `RankingView` para `next/dynamic(() => import(...), { ssr: false })` montados sob demanda.
  2. Substituir remounts por `key={JSON.stringify(...)}` por sincronização declarativa dos parâmetros de URL.
  3. Inicializar `state`/`queue` de forma síncrona (lazy initializer no `useState`) quando `SessionLibrary` montar no cliente.
- **Critérios de Aceite:** Redução mensurável no relatório de `pnpm web:build:hosting` (First Load JS < 240 kB nas rotas principais) e transição fluida sem perda de scroll ao abrir/fechar `?book=` ou `?mode=`.

---

### MEL-26 — Resolver preferência de idioma `en-US` não implementada (i18n)

- **Prioridade:** P2 — Médio | **Categoria:** Produto / UX (Web + Mobile) | **Esforço:** P (ocultar) ou G (implementar) | **Escopo:** `fix(web)`
- **Evidência:** [account-profile-tab.tsx](../apps/web/src/components/account/account-profile-tab.tsx#L150-L166), [layout.tsx](../apps/web/src/app/layout.tsx#L99) e [calendar.tsx](../apps/web/src/components/ui/calendar.tsx#L16).
- **Diagnóstico e Impacto:** A tela de Conta permite selecionar `English (US)` e salva `locale: "en-US"` na API, mas 100% da interface, `<html lang="pt-BR">`, `Calendar` e todas as chamadas `Intl.DateTimeFormat('pt-BR')` estão fixadas em português — gerando uma funcionalidade enganosa.
- **Especificação da Solução:**
  - **Curto prazo (recomendado):** Exibir apenas `Português (Brasil)` ativo (marcando `English (US)` como desabilitado / _"Em breve"_) até haver suporte real.
  - **Médio prazo (se i18n for prioridade de produto):** Centralizar dicionários de tradução (ex.: `next-intl` ou catálogo leve em `@bookself/shared`), sincronizar `<html lang>` e usar o `locale` do perfil em todos os formatadores `Intl` e no calendário.
- **Critérios de Aceite:** Nenhuma opção clicável na UI que não produza efeito real no comportamento da aplicação.

---

### MEL-27 — Adicionar metadados por rota, SEO técnico e suporte PWA offline

- **Prioridade:** P2 — Médio | **Categoria:** SEO / Acessibilidade / PWA (Web) | **Esforço:** M | **Escopo:** `feat(web)`
- **Evidência:** 9 de 12 rotas em `apps/web/src/app/` são `'use client'` sem export de `metadata`; ausência de `robots.ts`, `sitemap.ts`, `manifest.ts`, imagem OG e Service Worker.
- **Diagnóstico e Impacto:** Todas as rotas autenticadas compartilham o mesmo `<title>` genérico (prejudicando WCAG 2.4.2 _Page Titled_ e histórico do navegador). Além disso, sem `manifest.ts` e Service Worker de precache do export estático, recarregar a página Web sem internet falha com `ERR_INTERNET_DISCONNECTED`, desperdiçando parte do investimento feito na fila offline.
- **Especificação da Solução:**
  1. Envolver as 9 páginas cliente em finos Server Components `page.tsx` (como já ocorre em `vitrine/page.tsx`) exportando `metadata` próprio (`title`, `robots: { index: false }` nas áreas logadas).
  2. Adicionar `apps/web/src/app/robots.ts`, `sitemap.ts` (indexando `/login`, `/privacidade`, `/termos`), imagem OG dedicada e `manifest.ts` (PWA instalável).
  3. Avaliar Service Worker leve (Serwist/Workbox) para cachear o shell estático gerado em `infra/firebase/public` com invalidação segura por deploy.
- **Critérios de Aceite:** Cada rota renderiza `<title>` distinto no HTML estático gerado; `manifest.webmanifest`, `robots.txt` e `sitemap.xml` presentes em `infra/firebase/public`.

---

### MEL-28 — Alinhar ícone da marca e remover `background-attachment: fixed` no CSS Web

- **Prioridade:** P3 — Baixo | **Categoria:** Polimento Visual / Performance CSS | **Esforço:** P | **Escopo:** `style(web)`
- **Evidência:** [icon.png](../apps/web/src/app/icon.png), [redesign-plan.md](./redesign-plan.md#L187) e [globals.css](../apps/web/src/app/globals.css#L22-L28).
- **Diagnóstico e Impacto:** O ícone `icon.png` (e o splash `#234CD4` no Mobile) ainda reflete o tema azul anterior _Editorial Cobalt_, destoando do visual _Papel Neutro + Tinta & Verde-Musgo_. Em `globals.css`, `background-attachment: fixed` no `body` gera custo de repintura durante rolagem em navegadores móveis.
- **Especificação da Solução:** Atualizar `icon.png`, `apple-icon.png`, `favicon.ico` e assets Mobile para a identidade atual (com validação de produto) e substituir `background-attachment: fixed` por gradiente estático ou pseudo-elemento fixo com `pointer-events: none`.
- **Critérios de Aceite:** Identidade consistente entre Web, PWA e Mobile; rolagem suave sem repaints desnecessários.

---

## 7. Paridade Mobile, Estabilidade Nativa e Experiência Expo

### MEL-29 — Corrigir 4 bugs nativos críticos no aplicativo Mobile

- **Prioridade:** P0 — Crítico | **Categoria:** Corretude / Segurança (Mobile) | **Esforço:** P | **Escopo:** `fix(mobile)`
- **Evidência:**
  1. [account-profile-context.tsx](../apps/mobile/src/lib/account-profile-context.tsx#L31-L38): `hasStoredThemeSync()` consulta `globalThis.localStorage` (sempre `undefined` no iOS/Android nativo), fazendo `refreshProfile()` sobrescrever a escolha local de tema Claro/Escuro do usuário a cada abertura.
  2. [account.tsx](<../apps/mobile/app/(tabs)/account.tsx#L744-L753>): exclusão de conta só reautentica provedor `password`, quebrando com HTTP `403` para contas Google com sessão fora da janela de 5 min.
  3. [bible.tsx](<../apps/mobile/app/(tabs)/bible.tsx#L735>) e [L792](<../apps/mobile/app/(tabs)/bible.tsx#L792>): exibe `BIBLE_TRANSLATION` (`ARC`) fixo ignorando `profile.preferences.bibleTranslation`.
  4. [auth-context.tsx](../apps/mobile/src/lib/auth-context.tsx): `signOutAccount()` e `reauthenticateExpiredSession()` não chamam `cancelAllBookselfReminders()`, deixando lembretes locais disparando após logout por sessão expirada.
- **Especificação da Solução:**
  1. Substituir `hasStoredThemeSync()` por leitura assíncrona de `AsyncStorage` (ou flag exposta pelo `MobileThemeProvider`).
  2. Implementar fluxo de reautenticação Google (via `expo-auth-session` / credencial Firebase) antes de `DELETE /v1/me` para contas `google.com`.
  3. Ler `profile?.preferences.bibleTranslation ?? BIBLE_TRANSLATION` em `bible.tsx`.
  4. Chamar `cancelAllBookselfReminders()` centralmente dentro de `auth-context.tsx` em qualquer encerramento de sessão.
- **Critérios de Aceite:** Testes unitários cobrindo `account-profile-context` e cancelamento de lembretes no sign-out; troca de tradução refletida na tela Bíblia; exclusão de conta funcional para senha e Google.

---

### MEL-30 — Corrigir teclado, deep links, roteamento de notificações e alvos de toque no Mobile

- **Prioridade:** P1 — Alto | **Categoria:** UX / Acessibilidade Nativa (Mobile) | **Esforço:** M | **Escopo:** `fix(mobile)`
- **Evidência:** [sheet.tsx](../apps/mobile/src/components/ui/sheet.tsx#L18-L30), [screen.tsx](../apps/mobile/src/components/ui/screen.tsx#L61-L74), [reminders.ts](../apps/mobile/src/lib/reminders.ts#L88-L126), [\_layout.tsx](../apps/mobile/app/_layout.tsx#L20-L30), [index.tsx](<../apps/mobile/app/(tabs)/index.tsx#L420>) e [mobile-book-detail-sheet.tsx](../apps/mobile/src/components/mobile-book-detail-sheet.tsx#L817-L842).
- **Diagnóstico e Impacto:**
  1. `Sheet` não tem `KeyboardAvoidingView` nem fechamento por toque no backdrop, e nenhuma tela ativa `avoidKeyboard={true}` no `ScreenScrollView` — o teclado cobre inputs em praticamente todos os formulários modais.
  2. Notificações agendadas (`dailyBibleReminder` / `weeklyGoalsSummary`) não possuem payload `data` nem listener `addNotificationResponseReceivedListener`, abrindo sempre a aba padrão em vez de `/bible` ou `/reading`.
  3. `AuthNavigationGate` descarta o destino de deep links (ex.: `bookself://family?invite=CODE`) quando o usuário não está autenticado, enviando sempre para `/(tabs)` após login.
  4. Vários `Pressable` usam alturas entre `32px` e `44px`, violando a diretriz `>= 48px` do `AGENTS.md` (ex.: `+10 págs`, `Ver todos`, `Esqueci minha senha`, botões de fechar e avaliação).
- **Especificação da Solução:**
  1. Adicionar `KeyboardAvoidingView` (`padding` no iOS / `height` no Android) + backdrop clicável no `Sheet` e ativar `avoidKeyboard` nas telas com formulário.
  2. Incluir `data: { route: '/(tabs)/bible' | '/reading' }` nos gatilhos em `reminders.ts` e registrar listener de clique no `_layout.tsx` raiz (incluindo suporte a notificação ao finalizar Pomodoro em background).
  3. Guardar a URL pendente de deep link antes de redirecionar para `/auth` e navegar para ela após autenticação bem-sucedida.
  4. Ajustar todos os alvos de toque interativos para `minHeight: 48` (ou `hitSlop` compensatório) e adicionar checagem correspondente em `apps/mobile/src/lib/a11y-audit.test.ts`.
- **Critérios de Aceite:** Inputs visíveis acima do teclado em todos os sheets; toque em notificação navega à tela correta; deep link `bookself://family?invite=...` preservado após login; `a11y-audit.test.ts` verde.

---

### MEL-31 — Resiliência offline automática e arquivos reais (exportação/importação) no Mobile

- **Prioridade:** P1 — Alto | **Categoria:** Offline / Experiência Nativa (Mobile) | **Esforço:** M | **Escopo:** `feat(mobile)`
- **Evidência:** Ausência de `AppState` e `@react-native-community/netinfo` em `apps/mobile/`; [account.tsx](<../apps/mobile/app/(tabs)/account.tsx#L615>) (`Share.share({ message })`); [mobile-json-import-sheet.tsx](../apps/mobile/src/components/mobile-json-import-sheet.tsx).
- **Diagnóstico e Impacto:**
  1. Ao recuperar conexão ou voltar do background, a fila de mutações offline nunca sincroniza automaticamente até o usuário agir manualmente.
  2. A exportação JSON/CSV envia o texto inteiro via `Share.share({ message })`, o que não gera um arquivo `.json`/`.csv` real e pode estourar o limite de **1 MB do Binder no Android** (`TransactionTooLargeException`) em bibliotecas maiores.
  3. A importação JSON/CSV exige colar texto bruto em `TextInput` por falta de seletor nativo de arquivo.
- **Especificação da Solução:**
  1. Integrar `AppState` (`active`) e `@react-native-community/netinfo` para disparar `syncFromApi()` com debounce ao reconectar ou retornar ao primeiro plano.
  2. Adotar `expo-file-system` + `expo-sharing` para gravar arquivos temporários `.json`/`.csv` e compartilhar via folha nativa de arquivos.
  3. Adotar `expo-document-picker` para permitir selecionar arquivos `.json` e `.csv` diretamente no `mobile-json-import-sheet` e no importador CSV (e disponibilizar importação CSV também pela aba Livros).
- **Critérios de Aceite:** Fila offline descarrega automaticamente ao reativar rede; exportação gera arquivo `.json`/`.csv` válido mesmo > 1 MB; importação aceita seleção de arquivo ou colagem.

---

### MEL-32 — Fechar lacunas de paridade funcional Mobile vs Web

- **Prioridade:** P1 — Alto | **Categoria:** Produto / Paridade (Mobile) | **Esforço:** G | **Escopo:** `feat(mobile)`
- **Evidência:** Ausência total de `ranking`/`Ranking` e `sortBooks` em `apps/mobile/`; [mobile-book-detail-sheet.tsx](../apps/mobile/src/components/mobile-book-detail-sheet.tsx#L715); [family.tsx](../apps/mobile/app/family.tsx#L965-L1050); ausência de rota `/vitrine` nativa.
- **Diagnóstico e Impacto:** Diversos recursos recém-entregues na Web ainda não existem ou estão parciais no Mobile:
  1. **Rankings (Anual e Ranking da Vida)** ausentes (0%) em Livros e Mídias.
  2. **Ordenação da estante (`sortBooks`)** ausente em Livros.
  3. **Sessões inline no detalhe do livro** (Mobile apenas redireciona para `/reading` e não expõe `listBookReadingSessions`).
  4. **Família**: detalhe do familiar carrega apenas página 1 sem `nextCursor`, não exibe capas (`MobileCover`) e recarrega a cada troca de aba.
  5. **Vitrine pública**: sem rota nativa `/vitrine` para abrir links compartilhados no app.
- **Especificação da Solução:** Implementar em incrementos priorizados: (1) `sortBooks` + paginação/capas em `Família`; (2) `MobileRankingView` + `MobileAddToRankingSheet` em Livros e Mídias; (3) aba de sessões em `mobile-book-detail-sheet.tsx`; (4) rota `/vitrine` para visualização nativa de coleções compartilhadas.
- **Critérios de Aceite:** Paridade funcional validada entre Web e Mobile nas 5 capacidades acima, seguindo `DESIGN_TOKENS` e alvos `>= 48px`.

---

### MEL-33 — Preparar configuração de build e release Mobile (`eas.json`, iOS e Universal Links)

- **Prioridade:** P2 — Médio | **Categoria:** Release Engineering (Mobile) | **Esforço:** M | **Escopo:** `chore(mobile)`
- **Evidência:** [app.json](../apps/mobile/app.json#L1-L40) (sem bloco `ios`, cores `#234CD4` herdadas do Editorial Cobalt, sem `intentFilters`/`associatedDomains`), ausência de `eas.json` e hexes hardcoded em [mobile-collection-mosaic.tsx](../apps/mobile/src/components/mobile-collection-mosaic.tsx#L33-L83).
- **Diagnóstico e Impacto:** Sem `eas.json` e sem o bloco `ios` (`bundleIdentifier`, `supportsTablet`, `associatedDomains`, `infoPlist`), não há perfis padronizados de build (`development`/`preview`/`production`) nem suporte a builds iOS ou Universal/App Links para convites de Família e Vitrines.
- **Especificação da Solução:**
  1. Criar `apps/mobile/eas.json` com perfis `development`, `preview` e `production`.
  2. Completar `apps/mobile/app.json` com bloco `ios`, `android.intentFilters` / `ios.associatedDomains` para o domínio do Firebase Hosting (`/family`, `/vitrine`) e atualizar `#234CD4` para a paleta oficial (`#18181B` / `#FAFAFA` / `#15803D`).
  3. Substituir hexes hardcoded em `mobile-collection-mosaic.tsx` por tokens de `useMobileTheme()`.
- **Critérios de Aceite:** `npx expo config --type introspect` válido para Android e iOS; zero hexes do tema legado em `app.json` e componentes.

---

### MEL-34 — Definir estratégia de estilização (NativeWind v4) e otimizar listas Mobile

- **Prioridade:** P2 — Médio | **Categoria:** Arquitetura / Performance (Mobile) | **Esforço:** M | **Escopo:** `refactor(mobile)`
- **Evidência:** [apps/mobile/package.json](../apps/mobile/package.json#L20-L38), `apps/mobile/tailwind.config.js` (vazio), apenas 3 ocorrências de `className=` em todo o app; `query-string` sem imports diretos; 0 `React.memo` e 0 `RefreshControl` em `ScreenList`.
- **Diagnóstico e Impacto:** NativeWind v4, Tailwind CSS e `react-native-reanimated` adicionam complexidade ao Babel/Metro sem estarem de fato integrados aos `DESIGN_TOKENS` (quase toda a UI usa objetos `style={{ ... }}` recriados a cada render). Além disso, listas `FlatList` (`ScreenList`) recriam `renderItem` e cabeçalhos gigantes a cada render e não suportam pull-to-refresh.
- **Especificação da Solução:**
  1. **Decisão arquitetural:** ou (a) mapear integralmente `DESIGN_TOKENS` em `apps/mobile/tailwind.config.js` e migrar estilos para NativeWind, ou (b) remover NativeWind/Tailwind (e `react-native-css-interop`) adotando `StyleSheet.create` + hook `useThemedStyles` (reduzindo tempo de build e overhead de runtime).
  2. Verificar via build Android se `query-string` pode ser removido (se exigido apenas transitivamente por `expo-router`, documentar com precisão ou resolver via override); adicionar `"type": "module"` se compatível com Metro ou `.mjs` nos testes para eliminar avisos do Node.
  3. Memoizar itens de lista com `React.memo` + `useCallback` em `renderItem`, extrair `ListHeaderComponent` estável e adicionar `RefreshControl` nativo nas telas principais (`Início`, `Bíblia`, `Livros`, `Mídias`, `Coleções`, `Leitura`, `Família`).
- **Critérios de Aceite:** Decisão documentada em ADR; pull-to-refresh funcional nas listas principais; redução de re-renders de linhas durante rolagem/busca.

---

## 8. Qualidade de Engenharia, Testes, CI/CD e DevEx

### MEL-35 — Fechar lacunas críticas de testes automatizados (API, Web e Mobile)

- **Prioridade:** P1 — Alto | **Categoria:** Qualidade / Testes (Monorepo) | **Esforço:** G | **Escopo:** `test(repo)`
- **Evidência:**
  - API Go: ausência de `firestore_repository_test.go` em `apps/api/internal/family/` e `apps/api/internal/rankings/`; ausência de `middleware_test.go` e `sanitize_test.go` em `internal/platform/httpapi/`.
  - Web: apenas 7 arquivos de teste unitário (0 cobertura para `bookself-provider`, `auth-provider`, `theme-provider`, `civil-date`, `import-runner`); [web-smoke.mjs](../scripts/web-smoke.mjs) cria dados via `fetch()` em vez da UI, roda contra `next standalone` (diferente do Hosting estático de produção!) e não cobre `/collections`, `/vitrine`, `/reading`, `/family` nem rankings.
  - Mobile: apenas 4 arquivos de teste (25 testes); Maestro (`scripts/mobile-smoke/`) não cobre coleções, leitura, família, citações, notas nem importação.
- **Especificação da Solução:**
  1. Criar `firestore_repository_test.go` para `family` e `rankings`, teste cross-domain `books` + `rankings` + `reading` e `httpapi/middleware_test.go`.
  2. Rodar `web-smoke` servindo `infra/firebase/public` via `firebase emulators:exec --only auth,firestore,hosting` (paridade exata com produção!), exercitando criação/edição via formulários reais e adicionando verificações para `/collections`, `/vitrine`, `/reading`, `/family`, `RankingView` e viewport mobile `390×844`.
  3. Adicionar testes unitários para os reducers de sync extraídos (`MEL-18`), `civil-date`, `import-runner` e `account-profile-context`, e ampliar fluxos Maestro no Android.
- **Critérios de Aceite:** Todos os domínios Go possuem testes contra Firestore Emulator; `web-smoke` valida o artefato estático real de Hosting e fluxos críticos via UI.

---

### MEL-36 — Corrigir bugs de DevEx, WSL/Windows e scripts de monitoramento GCP

- **Prioridade:** P1 — Alto | **Categoria:** DevEx / Operação (Infra + Scripts) | **Esforço:** P | **Escopo:** `fix(infra)`
- **Evidência:**
  - Falta de `.gitattributes`: `scripts/env.sh` sofre checkout com 149 terminações `CRLF` no Windows, quebrando `./scripts/env.sh` no WSL Ubuntu (`env: 'sh\r': No such file or directory`).
  - [android-smoke.yml](../.github/workflows/android-smoke.yml#L34) fixa `go-version: '1.24'` contra `go 1.26.0` em `apps/api/go.mod`.
  - [configure-monitoring.ps1](../infra/scripts/configure-monitoring.ps1#L117) passa `--filter-projects=$ProjectId` sem o prefixo obrigatório `projects/` e omite alerta de `delete_count` do Firestore e **HTTPS Uptime Check em `/ready`**.
  - [setup-gcp.ps1](../infra/scripts/setup-gcp.ps1#L16-L23) omite APIs usadas (`monitoring`, `billingbudgets`, `firebasehosting`, `firebase`, `secretmanager`).
  - [env.sh](../scripts/env.sh#L96) trata HTTP `500` como `[ONLINE]`; [docker-compose.yml](../docker-compose.yml#L29) omite `GOOGLE_BOOKS_API_KEY`; `package.json` fixa `powershell` em `env:*` e `firebase-tools@latest` em `web:deploy:hosting`.
- **Especificação da Solução:**
  1. Criar `.gitattributes` na raiz impondo `* text=auto eol=lf` (`*.sh text eol=lf`, `*.cmd text eol=crlf`).
  2. Trocar `go-version: '1.24'` por `go-version-file: apps/api/go.mod` em `android-smoke.yml`.
  3. Corrigir `--filter-projects="projects/$ProjectId"`, adicionar alerta `delete_count` (80%/100% de 20k/dia) e criar Uptime Check HTTPS em `/ready` em `configure-monitoring.ps1`; habilitar APIs ausentes em `setup-gcp.ps1`.
  4. Corrigir checagem `200..399` e parser `.env` em `scripts/env.sh`, adicionar `GOOGLE_BOOKS_API_KEY` em `docker-compose.yml` e pinar `firebase-tools@15.24.0` em `package.json`.
- **Critérios de Aceite:** `./scripts/env.sh status` executa limpo no WSL Ubuntu reportando `5xx` como `[OFFLINE]`; scripts GCP validados com `--dry-run`/sintaxe.

---

### MEL-37 — Aprimorar CI/CD, deploy progressivo no Cloud Run e linters Go

- **Prioridade:** P2 — Médio | **Categoria:** CI/CD / Confiabilidade (Infra + API) | **Esforço:** M | **Escopo:** `ci(repo)`
- **Evidência:** [ci.yml](../.github/workflows/ci.yml#L17-L90), [deploy-api.yml](../.github/workflows/deploy-api.yml#L62-L87), [.golangci.yml](../apps/api/.golangci.yml#L1-L14), [service.yaml](../infra/cloudrun/service.yaml#L1-L34) e [.firebaserc](../infra/firebase/.firebaserc#L3).
- **Diagnóstico e Impacto:**
  1. `golangci-lint` está configurado em `apps/api/.golangci.yml` mas **nunca roda no CI**, e faltam linters críticos (`bodyclose`, `gosec`, `errorlint`, `noctx`, `nilerr`, `exhaustive`).
  2. `deploy-api.yml` envia 100% do tráfego direto à nova revisão antes de testar `/ready` e CORS (sem rollback automático) e não referencia secrets (`TMDB_API_KEY`, `GOOGLE_BOOKS_API_KEY`).
  3. `infra/cloudrun/service.yaml` diverge do deploy imperativo e omite `startupProbe`, `livenessProbe`, `CORS_ALLOWED_ORIGINS` e `cpu-throttling: 'true'`.
  4. Jobs do CI não possuem `timeout-minutes` nem cache de `.turbo`, `apps/web/.next/cache` ou Docker Buildx (Next.js é compilado até 3× em `main`).
- **Especificação da Solução:**
  1. Integrar `golangci-lint-action` (v2) ao job `go-api` e habilitar `bodyclose`, `gosec`, `errorlint`, `noctx` e `nilerr`.
  2. Em `deploy-api.yml`, publicar com `--no-traffic --tag candidate`, validar `/ready` e CORS na URL da revisão candidata e só então promover com `gcloud run services update-traffic --to-latest`.
  3. Adicionar `startupProbe` (`/health`), `livenessProbe` (`/health`), `cpu-throttling: 'true'` e `timeout-minutes` (10–15 min) + cache de `.turbo`, `.next/cache` e Buildx nos workflows.
  4. Proteger `.firebaserc` com aliases nomeados para reduzir risco de deploy acidental em produção a partir de máquina local.
- **Critérios de Aceite:** `golangci-lint` verde no CI; deploy de revisão com falha de `/ready` preserva 100% do tráfego na revisão anterior; tempo médio de CI reduzido via cache.

---

### MEL-38 — Evoluir tooling do monorepo, testes Docker locais e estratégia de backup Firestore

- **Prioridade:** P2 — Médio | **Categoria:** Governança / Tooling (Repo + Infra) | **Esforço:** M | **Escopo:** `chore(repo)`
- **Evidência:** [turbo.json](../turbo.json#L3-L19), [eslint.config.mjs](../eslint.config.mjs#L1-L46), [lefthook.yml](../lefthook.yml#L1-L13) e [docker-compose.yml](../docker-compose.yml#L68-L82).
- **Diagnóstico e Impacto:**
  1. `turbo.json` omite `env: ["NEXT_PUBLIC_*", "NEXT_OUTPUT_MODE"]` e `out/**` em `build` (risco de cache envenenado entre builds standalone e static export) e declara `lint: {}` sem script correspondente nos pacotes.
  2. `eslint.config.mjs` não ativa `eslint-plugin-react-hooks`, `@next/eslint-plugin-next` nem `eslint-plugin-jsx-a11y`, e não ignora `apps/mobile/android/**`, `apps/mobile/ios/**` e `.agents/**`.
  3. `lefthook.yml` não executa `gofmt` em arquivos `.go` no `pre-commit`.
  4. `.\bookself test` (`api-tests` em `docker-compose.yml`) roda sem `firebase-emulators` e pula `firestore-rules-smoke.mjs`, dando falso positivo local em relação ao CI.
  5. Não há estratégia ou runbook documentado de backup/export do Cloud Firestore (RPO/RTO ou trade-off do Always Free antes de migrações).
- **Especificação da Solução:**
  1. Declarar `env` e `out/**` em `turbo.json`; adicionar `eslint-plugin-react-hooks` e `@next/eslint-plugin-next` + ignores adequados em `eslint.config.mjs`; incluir checagem `gofmt` em `lefthook.yml`.
  2. Conectar `api-tests` ao serviço `firebase-emulators` em `docker-compose.yml` (executando também `firestore-rules-smoke.mjs`) e rodar `pnpm test` em `js-tests` com volume Linux isolado para `node_modules`.
  3. Documentar política de backup/export do Firestore (`gcloud firestore export` / PITR vs limitações do Free Tier) em `docs/deployment-firestore.md`.
- **Critérios de Aceite:** `pnpm lint`, `turbo run build` e `.\bookself test` refletem fielmente as verificações do CI.

---

## 9. Governança e Atualização de Documentação

### MEL-39 — Sincronizar documentação do repositório com o estado real do código

- **Prioridade:** P2 — Médio | **Categoria:** Documentação | **Esforço:** P | **Escopo:** `docs(repo)`
- **Evidência:**
  - Referências obsoletas a **Editorial Cobalt / paleta azul / `#78AAFF`**: [README.md](../README.md#L3) ([L113](../README.md#L113)), [docs/accessibility.md](./accessibility.md#L18-L38), [docs/architecture.md](./architecture.md#L112), [docs/ci-and-security.md](./ci-and-security.md#L52) e [AGENTS.md](../AGENTS.md#L147).
  - Contradições de deploy (**Vercel** vs Firebase Hosting; `GCP_SERVICE_ACCOUNT` inexistente e confusão Secrets vs Variables): [docs/deployment-gcp.md](./deployment-gcp.md#L45-L55), [AGENTS.md](../AGENTS.md#L16) e [docs/architecture.md](./architecture.md#L27).
  - Versões e triagem desatualizadas (**Go 1.24** vs `go 1.26.0`, **Zod v3** vs `zod ^4.6.7` já instalado, lista antiga de 58 CVEs de `go1.24.3`): [docs/ci-and-security.md](./ci-and-security.md#L104-L113), [README.md](../README.md#L11-L42) e [AGENTS.md](../AGENTS.md#L13).
  - Escopo obsoleto (**`"músicas"`** e _"Futuro movie/series"_) e omissão dos domínios `collections`, `family`, `rankings`, `reading` e da rota `/family`: [AGENTS.md](../AGENTS.md#L27) ([L232-L234](../AGENTS.md#L232-L234)), [docs/data-model.md](./data-model.md#L65-L83), [docs/design-system.md](./design-system.md#L54-L56) e [docs/redesign-plan.md](./redesign-plan.md#L12).
- **Especificação da Solução:** Atualizar todos os arquivos listados acima para refletir Go 1.26, Papel Neutro + 5 paletas curadas, Firebase Hosting estático, tabela única de variáveis de ambiente no GitHub Actions, escopo real (`book`, `movie`, `series`), todos os 9 pacotes em `apps/api/internal/`, rota `Família`, e reexecutar `pnpm audit` + `govulncheck` para atualizar a triagem em `docs/ci-and-security.md`.
- **Critérios de Aceite:** Zero referências conflitantes a `Editorial Cobalt`, `GCP_SERVICE_ACCOUNT`, `Go 1.24` (como requisito atual) ou `zod v3` na documentação principal.

---

### MEL-40 — Criar ADRs de decisões consolidadas (`0002`–`0007`) e `SECURITY.md`

- **Prioridade:** P3 — Baixo | **Categoria:** Governança / Arquitetura | **Esforço:** P | **Escopo:** `docs(docs)`
- **Evidência:** `docs/adr/` contém apenas [0001-tech-stack-and-monorepo.md](./adr/0001-tech-stack-and-monorepo.md); ausência de `SECURITY.md` e `.github/CODEOWNERS`.
- **Especificação da Solução:**
  1. Criar ADRs curtos e objetivos para as grandes decisões já tomadas (ou em curso):
     - `0002-static-web-firebase-hosting.md`
     - `0003-design-system-papel-neutro-and-themes.md`
     - `0004-family-sharing-bilateral-model.md`
     - `0005-rankings-single-document-and-summary-strategy.md`
     - `0006-live-media-catalog-coalescing-and-fallback.md`
     - `0007-wsl2-docker-dev-environment.md`
  2. Adicionar `SECURITY.md` (política de reporte de vulnerabilidades) e `.github/CODEOWNERS`.
- **Critérios de Aceite:** ADRs revisados e referenciados no `README.md`; `SECURITY.md` presente na raiz.

---

## 10. Plano de Execução Sugerido (Roadmap por Ondas)

| Onda                                                            | Objetivo                                                                                                                | Melhorias Incluídas                                                                                                                                  | Impacto Esperado                                                                                                                                                                |
| :-------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Onda 1 — Correções Críticas (1–2 dias)**                      | Eliminar risco de perda de dados, falhas de segurança P0, contradição LGPD e bugs nativos Mobile                        | `MEL-01`, `MEL-02`, `MEL-07`, `MEL-08`, `MEL-29`                                                                                                     | Zero perda de `rankSummary`, logout 100% compatível com LGPD, proteção real contra spoofing de rate limit e CSV Injection, estabilidade de tema/exclusão no Mobile              |
| **Onda 2 — Estabilidade, Free Tier & Contrato (1 semana)**      | Proteger cotas do Firestore, fechar bugs de transação/data/UI/a11y e blindar testes críticos                            | `MEL-03`, `MEL-04`, `MEL-05`, `MEL-06`, `MEL-09`, `MEL-10`, `MEL-14`, `MEL-15`, `MEL-16`, `MEL-20`, `MEL-23`, `MEL-24`, `MEL-30`, `MEL-35`, `MEL-36` | Proteção efetiva contra explosão de reads/writes no Firestore, CSP/HSTS ativos, exportação LGPD completa, contrato OpenAPI/Zod sem drift, testes Firestore em 100% dos domínios |
| **Onda 3 — Arquitetura, Paridade Mobile & CI/CD (2–3 semanas)** | Remover dívida técnica estrutural (provedores monolíticos/god components), fechar paridade Mobile e endurecer pipelines | `MEL-11`, `MEL-12`, `MEL-13`, `MEL-17`, `MEL-18`, `MEL-19`, `MEL-21`, `MEL-22`, `MEL-31`, `MEL-32`, `MEL-33`, `MEL-34`, `MEL-37`, `MEL-38`           | Redução drástica de duplicação Web ↔ Mobile, offline resiliente em ambos os clientes, Mobile com Rankings/arquivos reais/EAS, deploy seguro com revisão candidata no Cloud Run  |
| **Onda 4 — Polimento, Performance Web & Governança (1 semana)** | Reduzir bundle inicial, viabilizar PWA/SEO, resolver i18n e alinhar documentação/ADRs                                   | `MEL-25`, `MEL-26`, `MEL-27`, `MEL-28`, `MEL-39`, `MEL-40`                                                                                           | First Load JS enxuto, experiência PWA offline completa, títulos/SEO por rota e documentação 100% fiel ao código                                                                 |
