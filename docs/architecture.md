# Arquitetura do Sistema

## 1. Visão Geral

O **Bookself** adota uma arquitetura **API-First** com backend único em Go (monólito modular) servindo dois clientes de primeira classe: uma aplicação web em **Next.js** e uma aplicação mobile em **React Native (Expo)**. Toda a persistência e autenticação ficam no ecossistema **Google Cloud / Firebase** dentro dos limites do plano **Always Free**.

```mermaid
flowchart LR
    Web["apps/web\nNext.js + Tailwind + shadcn/ui"] -->|HTTPS + Firebase ID Token| API["apps/api\nGo API on Cloud Run"]
    Mobile["apps/mobile\nExpo + NativeWind"] -->|HTTPS + Firebase ID Token| API
    Web -.->|Login / Token| Auth["Firebase Auth"]
    Mobile -.->|Login / Token| Auth
    API -->|Verifica JWT| Auth
    API -->|Admin SDK| Firestore["Cloud Firestore\nAlways Free"]
```

---

## 2. Estratégia para Respeitar o Free Tier do GCP / Firebase

| Recurso               | Cota Gratuita Referencial                                     | Como o Bookself Otimiza                                                                                                                                      |
| :-------------------- | :------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Google Cloud Run**  | 2M req/mês, 180k vCPU-s, 360k GiB-s, scale-to-zero            | Binário Go estático (~15 MB) em imagem `distroless`, cold start em ms e baixo uso de memória (256 MiB / 1 vCPU).                                             |
| **Artifact Registry** | 0,5 GB/mês gratuito                                           | Multi-stage Dockerfile (`golang` → `distroless/static-debian12:nonroot`) + política de retenção mantendo apenas as últimas imagens.                          |
| **Cloud Firestore**   | 1 GiB storage, 50k reads/dia, 20k writes/dia, 20k deletes/dia | Progresso completo da Bíblia em 1 documento por plano; resumo do dashboard em `stats/summary` (1 read); paginação por cursor; zero acesso direto do cliente. |
| **Firebase Auth**     | 50k MAU gratuitos (Email/Senha, Google OAuth)                 | Token JWT verificado localmente na API Go com cache de chaves públicas / Firebase Admin SDK.                                                                 |
| **Vercel / Expo EAS** | Planos gratuitos para projetos pessoais                       | `apps/web` na Vercel (ou Cloud Run) e builds via Expo EAS Free Tier.                                                                                         |

---

## 3. Ambientes: Local vs Produção

### Desenvolvimento Local

- **API Go**: roda localmente na porta `8080` conectada à **Firebase Emulator Suite**:
  - Auth Emulator: `localhost:9099`
  - Firestore Emulator: `localhost:8081` _(porta 8081 para não colidir com a API Go em `8080`)_
  - Emulator UI: `localhost:4000`
- **Web & Mobile**: consomem a API Go local usando o cliente tipado de `packages/api-client`.

### Sessão e cache da biblioteca Web

- A Web aguarda o Firebase resolver a sessão para carregar a biblioteca. O cache de planos, atividade, livros e mídias usa chaves por UID. O modo demonstração guarda seus dados em uma chave própria e funciona no navegador.
- Ao trocar de conta ou sair, a Web reinicia a biblioteca e cancela as requisições de sincronização e de edição da sessão anterior. Ao voltar à mesma conta, o cache daquele UID permite consultar os dados quando a API estiver indisponível.
- O cache anterior, `bookself.web.v1`, não registra o dono dos dados. A Web deixa essa cópia intacta e começa o cache da conta com os dados recuperados da API. Edições que ficaram somente na cópia anterior não são importadas automaticamente.
- Sem Firebase configurado, a Web abre em modo demonstração. Para testar a API Go local com `AUTH_MODE=dev`, informe um UID em **Conta e preferências**. O cache da identidade de desenvolvimento tem sua própria chave.

### Produção (Google Cloud)

- **API Go**: deploy contínuo no **Cloud Run** (`min-instances=0`, `max-instances` limitado para proteção de cota, região `us-central1` ou `southamerica-east1` conforme cota Always Free — _priorizar `us-central1`/`us-east1`/`us-west1` que integram o Tier 1 do Cloud Run Always Free_).
- **Validação de startup**: em `APP_ENV=production` ou `staging`, a API exige `AUTH_MODE=firebase`, `STORAGE_BACKEND=firestore`, `GCP_PROJECT_ID` não-local, `CORS_ALLOWED_ORIGINS` explícito em `https://` (sem wildcard nem hosts locais) e ausência de `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST`. Perfis `dev`/`hybrid` e backends `memory`/`file` são restritos a ambientes locais (`development`/`test`).
- **Limites nas rotas e proteção contra abuso**:
  - **Payload JSON**: até `16 KiB` (`SMALL_BODY_BYTES`) em planos bíblicos e coleções, e `64 KiB` (`MAX_BODY_BYTES`) em livros e mídias; excessos retornam `413 payload_too_large`.
  - **Campos e coleções**: limites explícitos por campo (títulos/autores até 200 caracteres, notas até 5.000, URLs `http(s)` até 1.024, até 20 tags de 40 caracteres, até 150 capítulos por lote, `totalPages` até 50.000) retornando `400 validation_error`.
  - **Rate limit por identidade**: token bucket por `uid` autenticado (fallback por IP) e orçamento por grupo de rotas (`read`: 180 req/min, `write`: 60 req/min, `search`: 30 req/min por padrão), retornando `429 rate_limit_exceeded` com cabeçalho `Retry-After`.
- **Firestore Rules**: bloqueio total ao SDK cliente (`allow read, write: if false;`), garantindo que toda validação passe pela API Go.

---

## 4. Roadmap por Fases

1. **Fase 0 — Fundação & Governança** _(Atual)_: estrutura do monorepo, `AGENTS.md`, `docs/`, Conventional Commits (`commitlint` + `lefthook`), ESLint + Prettier, CI e esqueleto Go + pacotes compartilhados.
2. **Fase 1 — Skeleton Executável**: autenticação Firebase na API Go, conexão com Firestore Emulator, geração automática de `packages/api-client` a partir do `openapi.yaml`, bootstrap de `apps/web` e `apps/mobile`.
3. **Fase 2 — Core de Leitura Bíblica**: CRUD de planos/ciclos de leitura, marcação individual e em lote de capítulos, estatísticas por livro/testamento/total, histórico mensal e _streak_.
4. **Fase 3 — Gestão de Livros**: CRUD de livros, estantes/coleções, tags, avaliações, progresso por página e busca externa opcional (Google Books / Open Library).
5. **Fase 4 — Produção Free Tier**: pipeline de deploy para Cloud Run, configuração final de produção Firebase e publicação Web/Mobile.
6. **Fase 5 — Expansão Multi-mídia**: adição de `movie`, `series` e `music` sobre a base `mediaItems`.
