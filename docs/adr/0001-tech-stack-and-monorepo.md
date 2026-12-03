# ADR-0001: Stack Tecnológica, Banco Firestore e Estrutura em Monorepo

- **Status**: Aceito
- **Data**: 2026-12-03
- **Decisores**: Rodolfo + Equipe de Arquitetura

---

## Contexto

O projeto visa construir uma aplicação pessoal multiplataforma (Web e Mobile) inicialmente focada em **gestão de livros** e **acompanhamento de leitura bíblica**, com arquitetura extensível para **filmes, séries e músicas** no futuro.

Os requisitos principais são:

1. Backend em **Go** hospedado no **Free Tier do Google Cloud**.
2. Banco de dados e autenticação utilizando **Firebase / Google Cloud (Always Free)**.
3. Frontend Web em **Next.js + Tailwind CSS + shadcn/ui**.
4. Aplicativo Mobile com máximo reaproveitamento de código/tipagem no monorepo.
5. Governança clara para humanos e agentes de IA via `AGENTS.md` e **Conventional Commits**.

---

## Decisões

1. **Backend em Go + Google Cloud Run (Always Free)**
   - Go gera binários estáticos pequenos (~15 MB em `distroless`), com cold start rápido e baixo consumo de RAM, maximizando a cota gratuita do Cloud Run e Artifact Registry.
   - Adota-se um **monólito modular** em `apps/api/internal/` com módulos independentes (`platform`, `catalog`, `books`, `bible`, `users`).

2. **Cloud Firestore + Firebase Auth (100% GCP), acessados apenas pela API Go**
   - Embora bancos relacionais facilitem agregações ad-hoc, manter tudo no ecossistema Google Cloud / Firebase simplifica billing, IAM e operação em conta única.
   - Para contornar os limites diários do Firestore Always Free (50k reads / 20k writes) e preservar a integridade das agregações, clientes não acessam o Firestore diretamente (`firestore.rules` bloqueado). A API Go centraliza validação, agregação (`stats/summary`) e compactação do progresso bíblico (`completedChapters` em 1 documento por plano).

3. **Mobile em React Native (Expo + Expo Router + NativeWind) em vez de Flutter**
   - Como o Web já utiliza React + TypeScript + Tailwind + shadcn/ui, **Expo + NativeWind** permite compartilhar linguagem, contrato da API (`packages/api-client`), regras puras e catálogo dos 66 livros da Bíblia (`packages/shared`) em um único workspace TypeScript.

4. **Monorepo com pnpm workspaces + Turborepo + ESLint + Prettier + OpenAPI-First**
   - `pnpm` com `node-linker=hoisted` garante compatibilidade com Expo/Metro em monorepos.
   - **ESLint 9 (flat config) + Prettier** executam 100% em JavaScript puro dentro do runtime Node.js (evitando bloqueios de políticas de Controle de Aplicativo do Windows sobre binários nativos como `biome.exe`) e oferecem integração nativa com Next.js e Expo.
   - `apps/api/openapi/openapi.yaml` é a fonte única de verdade para gerar `packages/api-client`.
   - `lefthook` + `commitlint` garantem Conventional Commits e qualidade antes de cada commit.

---

## Consequências e Trade-offs

- **Positivas**:
  - Operação potencialmente a custo zero no GCP Always Free para uso pessoal/pequena escala.
  - Tipagem ponta a ponta entre Go (OpenAPI) e TypeScript (Next.js e Expo).
  - Base `mediaItems` evita refatoração estrutural ao adicionar filmes e músicas.
- **Trade-offs aceitos**:
  - Consultas analíticas complexas no Firestore exigem desnormalização controlada (`stats/summary` e `bibleActivity/{yyyy-mm}`) mantida pela API Go.
  - Em uso offline no mobile (planejado para etapas futuras), o app precisará sincronizar via endpoints da API Go em vez de usar o SDK offline direto do Firestore.
