# Arquitetura do Sistema

## 1. Visão Geral

O **Bookself** adota uma arquitetura **API-First** com backend único em Go (monólito modular) servindo dois clientes de primeira classe: uma aplicação web em **Next.js** e uma aplicação mobile em **React Native (Expo)**. Toda a persistência e autenticação ficam no ecossistema **Google Cloud / Firebase** dentro dos limites do plano **Always Free**.

```mermaid
flowchart LR
    Web["apps/web\nNext.js (static export + PWA)\nTailwind + shadcn/ui"] -->|HTTPS + Firebase ID Token| API["apps/api\nGo API on Cloud Run"]
    Mobile["apps/mobile\nExpo + StyleSheet"] -->|HTTPS + Firebase ID Token| API
    Web -.->|Login / Token| Auth["Firebase Auth"]
    Mobile -.->|Login / Token| Auth
    API -->|Verifica JWT| Auth
    API -->|Admin SDK| Firestore["Cloud Firestore\nAlways Free"]
```

---

## 2. Estratégia para Respeitar o Free Tier do GCP / Firebase

| Recurso                         | Cota Gratuita Referencial                                     | Como o Bookself Otimiza                                                                                                                                      |
| :------------------------------ | :------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Google Cloud Run**            | 2M req/mês, 180k vCPU-s, 360k GiB-s, scale-to-zero            | Binário Go estático (~15 MB) em imagem `distroless`, cold start em ms e baixo uso de memória (256 MiB / 1 vCPU).                                             |
| **Artifact Registry**           | 0,5 GB/mês gratuito                                           | Multi-stage Dockerfile (`golang` → `distroless/static-debian12:nonroot`) + política de retenção mantendo apenas as últimas imagens.                          |
| **Cloud Firestore**             | 1 GiB storage, 50k reads/dia, 20k writes/dia, 20k deletes/dia | Progresso completo da Bíblia em 1 documento por plano; resumo do dashboard em `stats/summary` (1 read); paginação por cursor; zero acesso direto do cliente. |
| **Firebase Auth**               | 50k MAU gratuitos (Email/Senha, Google OAuth)                 | Token JWT verificado localmente na API Go com cache de chaves públicas / Firebase Admin SDK.                                                                 |
| **Firebase Hosting / Expo EAS** | Planos gratuitos (Spark / Free Tier)                          | `apps/web` como exportação estática no Firebase Hosting (10 GB storage, 10 GB/mês) e builds via Expo EAS Free Tier.                                          |

---

## 3. Ambientes: Local vs Produção

### Desenvolvimento Local

A stack recomendada de desenvolvimento roda via **Docker Engine nativo no WSL Ubuntu** usando `.\bookself up` ou `.\bookself dev` (`docker-compose.dev.yml`), com portas dedicadas na faixa `47xxx` no host (mantendo as portas padrão dentro dos containers):

- **API Go**: roda em `http://localhost:47080` (`GET /health`) conectada à **Firebase Emulator Suite**:
  - Auth Emulator: `http://localhost:47099`
  - Firestore Emulator: `localhost:47081`
  - Emulator UI: `http://localhost:47400`
- **Web**: roda em `http://localhost:47300` (`next dev` com HMR) e consome a API Go local usando o cliente tipado de `packages/api-client`.
- **Mobile**: consome a API Go local usando o cliente tipado de `packages/api-client`.

### Sessão e cache da biblioteca Web e carregamento sob demanda

- A Web exige sessão autenticada na entrada (`WebAuthGate` redireciona visitantes para `/login`) e aguarda o Firebase resolver a sessão antes de carregar a biblioteca. O cache de planos, atividade, livros e mídias usa chaves isoladas por UID (`firebase:<uid>` ou `dev:<uid>`).
- **Carregamento sob demanda e invalidação seletiva (Web e Mobile)**:
  - A abertura do aplicativo não dispara mais `GET /health` nem pré-carrega todos os fluxos em cascata (`/v1/bible/plans`, `/v1/books`, `/v1/media`, `/v1/bible/plans/{id}/activity`).
  - O **Dashboard** (`/` na Web e aba Início no Mobile) solicita apenas `GET /v1/dashboard/summary` (**1 read** em `users/{uid}/stats/summary` contendo `books`, `media` e `bible` completo com `bookChapterCounts`, testamentos e janela de 7 dias) e só busca `GET /v1/books?status=in_progress&limit=4` quando `summary.books.inProgress > 0`.
  - A estante (`/books`), o catálogo pessoal (`/media`), os planos bíblicos (`/bible`) e o histórico mensal (`/v1/bible/plans/{planId}/activity`) carregam somente ao entrar em seus respectivos fluxos.
  - Mutações invalidam apenas os domínios afetados (`getInvalidatedDomainsForMutation`) e distinguem explicitamente estados de **skeleton**, **vazio** e **erro recuperável**.
- **Comparativo de carregamento inicial (antes vs. depois, medido em trace com Firestore Emulator — 55 livros + 55 mídias + plano bíblico ativo)**:
  - **Antes**: 6 requisições HTTP na abertura em cascata de 3 etapas (`GET /health` → `GET /v1/bible/plans` + `GET /v1/dashboard/summary` + `GET /v1/books?limit=20` + `GET /v1/media?limit=20` → `GET /v1/bible/plans/{id}/activity`), lendo >40 documentos no Firestore e calculando totais de mídias/Bíblia a partir de fatias parciais.
  - **Depois**: **1 requisição HTTP** (`GET /v1/dashboard/summary`, **1 read** no Firestore, `summary_latency_ms=1.71` no trace local) quando não há livros em andamento, ou **2 requisições HTTP** (`GET /v1/dashboard/summary` + `GET /v1/books?status=in_progress&limit=4`, total de **6 reads**: 1 do resumo + 5 da fatia de até 4 livros, `recent_latency_ms=103.54` no trace local) quando `books.inProgress > 0`, com totais exatos para bibliotecas acima de 50 itens.
- Ao trocar de conta ou sair, a Web reinicia a biblioteca e cancela as requisições de sincronização e de edição da sessão anterior. Ao voltar à mesma conta, o cache daquele UID permite consultar os dados quando a API estiver indisponível.
- O cache legado `bookself.web.v1` não registra o dono dos dados; a Web deixa essa cópia intacta e inicia o cache da conta com os dados recuperados da API.
- Sem Firebase configurado ou durante testes locais com `AUTH_MODE=dev`, a tela `/login` permite informar um UID local de desenvolvimento (`Bearer dev:<uid>`), isolado em sua própria chave de cache e bloqueado na API em `APP_ENV=production`/`staging`.

### Catálogo ao vivo de filmes e séries

Web e Mobile consultam `GET /v1/media/discover` e `GET /v1/media/search` pelo cliente tipado da API Go. Os dois fluxos exigem sessão. Quando a API está indisponível, a interface permite repetir a consulta e a biblioteca pessoal continua acessível conforme o estado da cópia local.

| Tipo   | Ordem de consulta                                                        |
| :----- | :----------------------------------------------------------------------- |
| Filmes | TMDB em `pt-BR` (com chave), Cinemeta, IMDb (busca), iTunes Brasil e EUA |
| Séries | TMDB em `pt-BR` (com chave), TVMaze                                      |

A API usa a primeira fonte com resultados úteis e mantém os resultados que chegaram se apenas detalhes opcionais falharem. Uma lista vazia exige que os provedores consultados tenham respondido sem títulos. Se uma consulta falhou e nenhum provedor retornou títulos, a API responde `502 upstream_error`. O campo `source` identifica a fonte original e os cartões de ambos os clientes exibem essa atribuição.

A API normaliza os espaços do termo e usa um hash sem distinção de maiúsculas, o tipo e o limite na chave de busca. Cada instância compartilha consultas idênticas em andamento e guarda respostas por 10 minutos na busca e por 15 minutos na descoberta, com até 100 chaves em memória. O cancelamento do último solicitante encerra a consulta compartilhada. Cada instância admite até 64 consultas distintas em andamento e 16 chamadas de provedor simultâneas, com orçamento de 9 segundos por consulta e de 1,5 segundo por chamada, incluindo a fila.

Os registros estruturados `media_catalog_lookup` e `media_catalog_provider` permitem agregar contagens, taxa de acerto do cache (`hit`), requisições compartilhadas (`coalesced`), falhas e latência (`duration_ms`) por operação, tipo de mídia, provedor e resultado no Cloud Logging. Os registros da aplicação usam campos de baixa cardinalidade e omitem termos de busca, URLs, credenciais e IDs de conta. Para revisar a retenção dos logs HTTP automáticos do Cloud Run, considere que o campo `httpRequest.requestUrl` pode conter o parâmetro `q` e aplique a política de retenção do ambiente a essa rota. [Consultas de agregação no Cloud Logging](https://docs.cloud.google.com/logging/docs/analyze/examples)

No Observability Analytics, use o nome da vista de logs do ambiente no lugar de `VISTA_DE_LOGS` para calcular o volume e o p95 por hora. A divisão da contagem com `cache = 'hit'` pelo volume de consultas mede o acerto do cache.

```sql
SELECT
  TIMESTAMP_TRUNC(timestamp, HOUR) AS hour,
  JSON_VALUE(json_payload.msg) AS event,
  JSON_VALUE(json_payload.operation) AS operation,
  JSON_VALUE(json_payload.media_type) AS media_type,
  JSON_VALUE(json_payload.provider) AS provider,
  JSON_VALUE(json_payload.outcome) AS outcome,
  JSON_VALUE(json_payload.cache) AS cache,
  COUNT(*) AS volume,
  APPROX_QUANTILES(SAFE_CAST(JSON_VALUE(json_payload.duration_ms) AS INT64), 100)[OFFSET(95)] AS p95_ms
FROM `VISTA_DE_LOGS`
WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 24 HOUR)
  AND JSON_VALUE(json_payload.msg) IN ('media_catalog_lookup', 'media_catalog_provider')
GROUP BY hour, event, operation, media_type, provider, outcome, cache
ORDER BY hour DESC
```

### Produção (Google Cloud)

- **API Go**: deploy contínuo no **Cloud Run** (`min-instances=0`, `max-instances` limitado para proteção de cota, região `us-central1` ou `southamerica-east1` conforme cota Always Free — _priorizar `us-central1`/`us-east1`/`us-west1` que integram o Tier 1 do Cloud Run Always Free_).
- **Validação de startup**: em `APP_ENV=production` ou `staging`, a API exige `AUTH_MODE=firebase`, `STORAGE_BACKEND=firestore`, `GCP_PROJECT_ID` não-local, `CORS_ALLOWED_ORIGINS` explícito em `https://` (sem wildcard nem hosts locais) e ausência de `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST`. Perfis `dev`/`hybrid` e backends `memory`/`file` são restritos a ambientes locais (`development`/`test`).
- **Limites nas rotas e proteção contra abuso**:
  - **Payload JSON**: até `16 KiB` (`SMALL_BODY_BYTES`) em planos bíblicos e coleções, e `64 KiB` (`MAX_BODY_BYTES`) em livros e mídias; excessos retornam `413 payload_too_large`.
  - **Campos e coleções**: limites explícitos por campo (títulos/autores até 200 caracteres, notas até 5.000, URLs `http(s)` até 1.024, até 20 tags de 40 caracteres, até 150 capítulos por lote, `totalPages` até 50.000) retornando `400 validation_error`.
  - **Rate limit por identidade**: token bucket por `uid` autenticado (fallback por IP) e orçamento por grupo de rotas (`read`: 180 req/min, `write`: 60 req/min, `search`: 30 req/min por padrão), retornando `429 rate_limit_exceeded` com cabeçalho `Retry-After`.
- **Firestore Rules**: bloqueio total ao SDK cliente (`allow read, write: if false;`), garantindo que toda validação passe pela API Go.

---

## 4. Evolução do Sistema e Governança de CI

1. **Fase 0 — Fundação & Governança** _(Concluída)_: estrutura do monorepo, `AGENTS.md`, `docs/`, Conventional Commits (`commitlint` + `lefthook`), ESLint + Prettier, CI e contrato OpenAPI 3.1.
2. **Fase 1 — Skeleton Executável** _(Concluída)_: autenticação Firebase na API Go, conexão com Firestore Emulator, geração automática de `packages/api-client` a partir do `openapi.yaml` e bootstrap de `apps/web` e `apps/mobile`.
3. **Fase 2 — Core de Leitura Bíblica** _(Concluída)_: CRUD de planos/ciclos guiados de leitura, marcação individual e em lote de capítulos, estatísticas por livro/testamento/total, notas/versículos em destaque, histórico mensal e _streak_.
4. **Fase 3 — Estante, Coleções e Conquistas** _(Concluída)_: CRUD de livros com citações e notas, importação por ISBN/CSV, coleções mistas com vitrine compartilhável, sistema de 28 badges temáticos e níveis de leitor (`/achievements`) e alertas programáveis de leitura para livros e Bíblia (notificações nativas/navegador e exportação `.ics`).
5. **Fase 4 — Expansão Multi-mídia e Design System Papel Neutro** _(Concluída)_: `movie` e `series` sobre `mediaItems`, catálogo ao vivo (`discover`/`search`), avanço rápido de episódios, rankings, compartilhamento bilateral **Família**, **Vitrine pública** e design system unificado **Papel Neutro + Tinta & Verde-Musgo** (com 5 paletas curadas) em Web e Mobile.
6. **Fase 5 — Hardening de Produção, CI e Segurança** _(Concluída)_: smoke tests end-to-end com Firebase Emulators, testes de integração Firestore/isolamento por conta, verificações obrigatórias em `main` e triagem contínua documentada em [docs/ci-and-security.md](./ci-and-security.md).

### Operação da API

Use `/health` para verificar que o processo responde e `/ready` para
monitorar dependências críticas. A verificação do Firestore tem prazo de
800 ms e reutiliza o resultado durante um minuto por instância.

No Cloud Monitoring, monitore disponibilidade por HTTPS em `/ready`,
percentil 95 da latência e proporção de respostas 5xx do Cloud Run. Use
`route` como dimensão de baixa cardinalidade nos logs estruturados
`http request` e `request_id` para localizar uma requisição. O evento
`dependency readiness` registra o resultado do Firestore sem identificar
usuários. O evento catalog provider request permite agregar falhas e latência por provedor.
Use as métricas nativas de leituras e escritas de documentos para
acompanhar as cotas. Alerte em 80% e 100% do limite diário e associe as
notificações ao orçamento do projeto.

Se a prontidão falhar, verifique a revisão em execução, os sinais do Firestore
e as permissões da conta de runtime. Para 401, compare a configuração do
Firebase Auth entre Web, Mobile e API. Para 502 ou 503 nas rotas de busca,
confira a disponibilidade do provedor. Se a regressão começou com uma
publicação, encaminhe o tráfego do Cloud Run à revisão anterior e confirme
a recuperação da prontidão.
