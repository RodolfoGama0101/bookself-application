# Plano de redesenho v2 — Minimalismo (Papel Neutro + Tinta & Verde-Musgo)

## Motivação

O visual anterior (_Editorial Cobalt_) acumulava fundos azulados saturados, três famílias tipográficas concorrentes (`Literata`, `Open Sans`, `JetBrains Mono`), excesso de blocos simultâneos por tela e navegação desalinhada entre Web e Mobile.

A v2 descarta o visual anterior e reconstrói a interface **uma tela por vez**, começando pelo essencial e com validação visual no navegador em cada entrega.

## Nova direção visual

- **Paleta:** Papel Neutro (`#FAFAFA` / `#09090B`), bordas finas `1px`, tinta grafite (`#18181B` / `#FAFAFA`) para ações principais e verde-musgo (`#15803D` / `#4ADE80`) exclusivamente para progresso e conclusão.
- **Tipografia:** `Plus Jakarta Sans` na Web e fonte do sistema no Expo, com `tabular-nums` nativo para números e métricas.
- **Navegação unificada:** 5 destinos principais (**Início**, **Bíblia**, **Livros**, **Mídias**, **Conta**) no Web Desktop, Web Mobile e Mobile Native, com **Coleções** e **Leitura** como rotas secundárias.
- **Detalhes técnicos:** ver [docs/design-system.md](./design-system.md) e [AGENTS.md](../AGENTS.md).

## Roadmap por etapas

| Etapa      | Escopo                                                                      | Web                                                         | Mobile                                                  | Status    |
| :--------- | :-------------------------------------------------------------------------- | :---------------------------------------------------------- | :------------------------------------------------------ | :-------- |
| **Fase 0** | Fundação, `AGENTS.md`, `DESIGN_TOKENS`, tipografia, primitivos e `AppShell` | Sidebar `224px`, header `h-14`, tab bar 5 abas, `max-w-4xl` | Splash neutro, header e tab bar 5 abas, primitivos flat | Concluída |
| **Tela 1** | Autenticação                                                                | `/login` limpo e centralizado                               | `/auth` minimalista                                     | Concluída |
| **Tela 2** | Início                                                                      | `/` focado em continuar lendo + leitura do dia              | `(tabs)/index`                                          | Concluída |
| **Tela 3** | Bíblia                                                                      | `/bible` direto com progresso, hoje, livro e capítulos      | `(tabs)/bible`                                          | Concluída |
| **Tela 4** | Livros                                                                      | `/books` com busca, filtros simples e cadastro em modal     | `(tabs)/books`                                          | Concluída |
| **Tela 5** | Mídias                                                                      | `/media` alternando Minha lista e Explorar                  | `(tabs)/media`                                          | Concluída |
| **Tela 6** | Conta                                                                       | `/account` agrupada (perfil, tema, atalhos, sessão)         | `(tabs)/account`                                        | Concluída |
| **Tela 7** | Coleções & Vitrine                                                          | `/collections`, `/vitrine`                                  | `/collections`, `/collection/[id]`                      | Concluída |
| **Tela 8** | Leitura & Metas + Legais e 404                                              | `/reading`, `/termos`, `/privacidade`, `not-found`          | `/reading`                                              | Concluída |

## O que foi desenvolvido (Fase 0 + Telas 1–8 + Polimento Geral)

> Este trabalho partiu da base `shadcn/ui` e da política mobile-first integradas em `main` (PR #91), concluiu Fase 0 + Telas 1–4 no PR #92 e finalizou Telas 5–8 + polimento geral nesta entrega.

### Fase 0 — Fundação e Shell

- **Tokens e contraste:** `packages/shared/src/design-tokens.ts` e `packages/shared/src/design-tokens.test.ts` reescritos para **Papel Neutro + Tinta & Verde-Musgo** (temas Claro e Escuro) e validados por WCAG 2.2 AA.
- **Tipografia:** removidas `Literata`, `Open Sans` e `JetBrains Mono`; adotada `@fontsource-variable/plus-jakarta-sans` em `apps/web/package.json`, `apps/web/src/app/layout.tsx`, `apps/web/tailwind.config.ts` e `apps/web/src/app/globals.css`.
- **Shell Web e Mobile:** reconstruídos `apps/web/src/components/app-shell.tsx` (sidebar `224px` + conteúdo `max-w-4xl` no desktop, header `h-14` + barra inferior de 5 abas no mobile) e `apps/web/src/components/web-auth-gate.tsx`; atualizados `apps/mobile/app/_layout.tsx` e `apps/mobile/app/(tabs)/_layout.tsx`.
- **Primitivos flat:** ajustados `card`, `button`, `input`, `select`, `page-header`, `dialog`, `stat-card` e `empty-state` na Web, além de `page-header`, `card`, `input`, `empty-state` e `screen` no Mobile.
- **Previsibilidade de env vars:** adicionado `.trim()` em `isFirebaseAuthConfigured()` (`apps/web/src/lib/firebase.ts`).
- **Documentação:** atualizados `AGENTS.md`, `docs/design-system.md` e este plano.

### Tela 1 — Autenticação

- **Arquivos:** `apps/web/src/app/login/page.tsx` e `apps/mobile/app/auth.tsx`.
- **Mudanças:** layout centrado em coluna única (`max-w-[400px]`) com card flat; removidos split-screen hero azul-marinho, header curvo escuro, citações editoriais, sombras pesadas e callout com `ShieldCheck`.

### Tela 2 — Início

- **Arquivos:** `apps/web/src/app/page.tsx`, `apps/mobile/app/(tabs)/index.tsx` e remoção de `apps/web/src/components/dashboard-resume.tsx` (mantidos `apps/web/src/lib/dashboard-resume.ts` e `dashboard-resume.test.ts`).
- **Mudanças:** 3 blocos focados — faixa única de métricas (`4` colunas no desktop / `2×2` no mobile), **Leitura bíblica de hoje** e **Lendo agora** (com atalhos discretos para **Coleções** e **Leitura & Metas** no Mobile).

### Tela 3 — Bíblia

- **Arquivos:** `apps/web/src/app/bible/page.tsx`, `apps/web/src/components/bible/create-plan-dialog.tsx` e `apps/mobile/app/(tabs)/bible.tsx`.
- **Mudanças:** removidos hero escuro (`feature`), `rgba` azul hardcoded, fonte Georgia serif, 66 mini barras de progresso e grade inline duplicada no Mobile; opções secundárias de ciclo, cronograma, histórico mensal e notas ficam sob demanda (_progressive disclosure_).

### Tela 4 — Livros

- **Arquivos:** `apps/web/src/app/books/page.tsx` e `apps/mobile/app/(tabs)/books.tsx`.
- **Mudanças:** removidos os 4 KPI cards separados na Web; formulários de criação e edição movidos para `Dialog` (`shadcn/ui`); toolbar simplificada e alternador Grade/Lista oculto no mobile; deduplicado alerta de erro sobre o `EmptyState` de erro; barras de progresso em verde-musgo. No Mobile, ação `+ Novo livro` (`testID="book-new"`) movida para o `PageHeader`, removendo botões duplicados e FAB com sombra.

### Tela 5 — Mídias

- **Arquivos:** `apps/web/src/app/media/page.tsx`, `apps/web/src/components/media/watching-now-hero.tsx`, `apps/web/src/components/media/recommended-discoveries-strip.tsx`, `apps/mobile/app/(tabs)/media.tsx`, `apps/mobile/src/components/mobile-watching-now-card.tsx` e `apps/mobile/src/components/mobile-media-discoveries.tsx`.
- **Mudanças:** removidos os 4 KPI cards na Web (resumo compacto no `PageHeader`), alternância flat **Minha lista** / **Explorar**, cadastro manual movido para `Dialog`, hero de "Assistindo agora" convertido para card flat neutro com progresso verde-musgo (`tone="success"`), alertas responsivos e deduplicados sobre `EmptyState`. No Mobile, ação `Nova mídia` (`testID="media-new"`) movida para o `PageHeader`, removendo FAB com sombra, `serifFont` e `colors.feature`.

### Tela 6 — Conta

- **Arquivos:** `apps/web/src/app/account/page.tsx` e `apps/mobile/app/(tabs)/account.tsx`.
- **Mudanças:** hero escuro substituído por card flat de perfil, layout em coluna única agrupada (`space-y-5`), removidos caixas decorativas de ícones, `font-serif` e texto legado `"papel azul"`, badges neutros/offline migrados de `'info'` azul para `'secondary'`, e atalhos adicionados para `/collections` e `/reading`. Preservados `'Sair da conta Firebase'` e `testID`s mobile (`account-sign-out`, `account-confirm-sign-out`).

### Tela 7 — Coleções & Vitrine

- **Arquivos:** `apps/web/src/app/collections/page.tsx`, `apps/web/src/app/vitrine/page.tsx`, `apps/web/src/components/collections/collection-share-panel.tsx`, `apps/web/src/components/collections/vitrine-showcase-client.tsx`, `apps/web/src/components/collections/collection-mosaic.tsx`, `apps/mobile/app/collections.tsx`, `apps/mobile/app/collection/[id].tsx` e `apps/mobile/src/components/mobile-collection-mosaic.tsx`.
- **Mudanças:** formulários de criação e edição movidos para modais `Dialog` (`shadcn/ui`), master-detail em `lg:grid-cols-[310px_1fr]`, borda flat no card selecionado (sem glow `ring-2`), faixa única dividida para métricas (`Acervo`, `Conclusão`, `Nota média`) com progresso `tone="success"` e estrela `text-warning`, `CollectionSharePanel` sob demanda (_progressive disclosure_), mosaicos flat sem gradientes/serifa/azul legado e erro deduplicado em `EmptyState`.

### Tela 8 — Leitura & Metas, Páginas Legais e 404

- **Arquivos:** `apps/web/src/app/reading/page.tsx`, `apps/web/src/components/reading/focus-timer-card.tsx`, `apps/web/src/components/reading/consistency-heatmap.tsx`, `apps/web/src/app/termos/page.tsx`, `apps/web/src/app/privacidade/page.tsx`, `apps/web/src/app/not-found.tsx`, `apps/mobile/app/reading.tsx`, `apps/mobile/src/components/reading/mobile-focus-timer.tsx` e `apps/mobile/src/components/reading/mobile-consistency-heatmap.tsx`.
- **Mudanças:** timer de foco convertido de bloco escuro `reading-feature`/`bg-feature` para card flat neutro com ponto pulsante `bg-success`, seletor flat `Livre` / `Pomodoro 25m` e `data-testid="focus-timer-clock"` preservado; formulário manual de sessão movido para `Dialog` (Web) e `Sheet` (Mobile); `ConsistencyHeatmap` e `Histórico de sessões` em largura total; `Ritmo semanal` e `Marcos de leitura` em `lg:grid-cols-2` com barras/ícones em verde-musgo; editor de metas ajustado para 2 colunas (sem truncamento de `Select`); páginas legais em coluna única (`max-w-3xl`) com links neutros; página 404 com borda sólida `border-border` e rótulo `Erro 404` sem `ALL CAPS`.

### Polimento Geral e Limpeza de Resíduos

- **Deduplicação e alertas responsivos:** deduplicado `<Alert>` superior em `apps/web/src/app/bible/page.tsx` quando `plans.length === 0 && queries.plans.status === 'error'`; wrappers flex movidos para dentro de `<Alert>` em `reading/page.tsx`, `collections/page.tsx`, `bible/page.tsx` (notas) e `book-quotes-panel.tsx` (garantindo ícone + espaçamento limpo entre texto e botão).
- **Login:** altura mínima de toque de `"Esqueci minha senha"` elevada para `min-h-9` (`36px`) e padding uniforme `p-6` no card **Modo dev local** (`apps/web/src/app/login/page.tsx`).
- **Componentes compartilhados:** removidos `font-serif`, `reading-feature`, `colors.feature`, `rgba(166, 198, 255, 0.25)` e `shadow-sm` legados em `progress-bar.tsx`, `confirm-dialog.tsx`, `book-quotes-panel.tsx`, `sync-status-banner.tsx`, `book-cover.tsx`, `media-cover.tsx`, `mobile-collection-mosaic.tsx` e `globals.css`.
- **Preservações intencionais:** chaves `feature` em `packages/shared/src/design-tokens.ts` (exigidas por `accessibility.test.ts` e `design-tokens.test.ts`). Os ícones Web/Mobile (`icon.png`, `apple-icon.png`, `favicon.ico`, `opengraph-image.png` e assets Expo) foram posteriormente atualizados para **Papel Neutro + Tinta & Verde-Musgo** na Onda 4 (`MEL-28`).

## Tamanhos de bundle Web (`pnpm web:build:hosting`)

| Rota           |      Size | First Load JS |
| :------------- | --------: | ------------: |
| `/`            | `8.09 kB` |      `244 kB` |
| `/_not-found`  |   `122 B` |      `103 kB` |
| `/account`     |   `17 kB` |      `306 kB` |
| `/bible`       | `17.8 kB` |      `339 kB` |
| `/books`       | `12.6 kB` |      `316 kB` |
| `/collections` | `10.2 kB` |      `294 kB` |
| `/login`       | `9.23 kB` |      `223 kB` |
| `/media`       | `13.9 kB` |      `298 kB` |
| `/privacidade` |   `166 B` |      `106 kB` |
| `/reading`     | `16.7 kB` |      `342 kB` |
| `/termos`      |   `166 B` |      `106 kB` |
| `/vitrine`     | `5.59 kB` |      `189 kB` |

`First Load JS shared by all`: **`103 kB`** (`17/17` páginas estáticas geradas e copiadas para `infra/firebase/public`).

## Estratégia de testes e validação

### Comandos obrigatórios (antes de abrir/atualizar PR)

```bash
pnpm lint
pnpm format:check            # no Windows, validar ao menos os arquivos tocados com npx --no-install prettier --check <arquivos>
pnpm typecheck
pnpm test
pnpm web:build:hosting
pnpm api:generate && git diff --exit-code -- packages/api-client/src/generated/schema.ts
```

_(Na VM Linux utilizada nesta execução, o wrapper `/opt/nvm/current/bin/pnpm` não possui shebang para o `turbo`, então `typecheck` e `test` foram executados via `pnpm -r --if-present run typecheck` e `pnpm -r --if-present run test`, com todos os 4 pacotes TS verdes: `@bookself/shared`, `@bookself/api-client`, `@bookself/web` e `@bookself/mobile`.)_

### O que a suíte automatizada (`pnpm test`) garante

- **`packages/shared/src/accessibility.test.ts`:** verifica matematicamente contraste WCAG 2.2 AA (`>= 4.5:1` para texto, `>= 3.0:1` para elementos não textuais) em todos os pares de `DESIGN_TOKENS` (Claro e Escuro).
- **`packages/shared/src/design-tokens.test.ts`:** valida integridade e paridade dos tokens compartilhados.
- **`apps/web/src/lib/a11y-audit.test.ts`:** proíbe `<button>`, `<input>`, `<select>`, `<textarea>` e `NativeSelect` crus fora de `apps/web/src/components/ui/`, exige `label` em `<Progress>`, `aria-label` em botões de ícone e `id`/label em campos.
- **`apps/mobile/src/lib/a11y-audit.test.ts`:** exige `accessibilityRole` em todo `<Pressable>`, `label` em `ProgressBar`/`SwitchField` e `accessibilityLabel` em `Checkbox`.

### Checks obrigatórios do CI (`.github/workflows/ci.yml`)

1. `Conventional Commits` (`commitlint`)
2. `Lint, Format, Typecheck & Test (JS/TS)`
3. `Go Vet & Test` (`gofmt`, `go vet`, regras do Firestore, `go test -race`)
4. `Web smoke with Firebase emulators` (Playwright em fluxos reais autenticados)

### Contratos de Smoke E2E preservados

- **`scripts/web-smoke.mjs`:**
  - `/login`: botão `'Criar conta'`, labels `'E-mail'` e `'Senha'`, submit `'Criar conta'` e ausência de `'Modo demonstração'`.
  - `/`: heading `'Sua biblioteca'`.
  - `/bible`: `<p>` com o nome do plano e `<h2>` batendo `/1\s+de\s+1\.?189\s+capítulos\s+lidos/`.
  - `/books`: exibição do título do livro.
  - `/media?saved`: exibição do título da mídia.
  - `/account`: botão `'Sair da conta Firebase'`.
- **`scripts/mobile-smoke/register.yml` e `scripts/mobile-smoke/library.yml`:**
  - Auth: `auth-mode-sign-up`, `auth-email`, `auth-password`, `auth-password-confirmation`, `auth-submit-button`, `'Fechar aviso'`.
  - Livros: `book-new`, `book-title`, `book-author`, `book-save`, `book-advance-pages`, `'10 / 250 págs'`, `'Nenhum livro encontrado'`.
  - Bíblia: `bible-new-plan`, `bible-plan-title`, `bible-save-plan`, `bible-book-GEN`, `bible-close-chapters`, `bible-chapter-1`, `'1 de 50 capítulos'`.
  - Mídias & Conta: `media-new`, `media-mode-saved`, `media-mode-explore`, `media-save-catalog-item`, `account-sign-out`, `account-confirm-sign-out`.

### Validação visual geral (todas as 12 rotas)

Validada ao vivo no navegador em **Desktop (`1440×900`)** e **Mobile (`390×844`)**, temas **Claro** e **Escuro**, cobrindo `/login`, `/`, `/bible`, `/books`, `/media`, `/account`, `/collections`, `/vitrine`, `/reading`, `/termos`, `/privacidade` e `/404-check`:

- **Overflow horizontal:** `0px` em todas as 12 rotas, em ambos viewports e temas.
- **Erros JS / React hydration:** nenhum em nenhuma rota (apenas erros de rede CORS/`net::ERR_FAILED` esperados contra a API local offline e HTTP `404` esperado em `/404-check`).
- **Consistência visual:** zero ocorrências de `font-serif`, `bg-feature`, `reading-feature` ou `"papel azul"`; alertas responsivos com espaçamento correto; `/bible` e `/collections` sem erro duplicado; `/reading` com editor de metas sem truncamento e timer neutro; `/login` com `"Esqueci minha senha"` (`36px`) e card **Modo dev local** com padding `p-6`.

### Subir a Web localmente em Modo dev local (sem alterar `.env.local`)

No Windows PowerShell, passar `""` para uma variável de ambiente a remove e faz o Next.js recarregar `apps/web/.env.local`. Use um espaço único (`" "`) — combinado com o `.trim()` em `apps/web/src/lib/firebase.ts` — para desabilitar o Firebase Auth apenas na sessão atual:

```powershell
$env:NEXT_PUBLIC_USE_FIREBASE_EMULATORS="false"; $env:NEXT_PUBLIC_FIREBASE_API_KEY=" "; $env:NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=" "; $env:NEXT_PUBLIC_FIREBASE_PROJECT_ID=" "; pnpm --filter @bookself/web dev
```

Depois, abra `http://localhost:3000/login` e entre via **Modo dev local** (`dev-user`).

## Achados técnicos, ajustes aplicados e pendências conhecidas

### Ajustes descobertos e corrigidos durante a validação visual

1. **Fallback do `.env.local` no PowerShell:** adicionado `.trim()` em `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` e `NEXT_PUBLIC_FIREBASE_PROJECT_ID` (`apps/web/src/lib/firebase.ts`).
2. **Truncamento no `ThemeVisualPicker` (desktop):** trocado `truncate` por `leading-snug` em `apps/web/src/components/account/theme-visual-picker.tsx`.
3. **Botão espremido ou colado no `<Alert>`:** como `<Alert>` envolve `children` em um `div` interno, classes `flex` no container externo ignoram o `gap` ou não quebram linha no mobile. Padronizado wrapper interno `<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">` com botão `w-full shrink-0 sm:w-auto` em `/`, `/bible` (planos e notas), `/books`, `/media`, `/collections`, `/vitrine`, `/reading` e `book-quotes-panel.tsx`.
4. **Variáveis não usadas em `apps/mobile/app/(tabs)/bible.tsx`:** removidos `inlinePct`, `inlineTodaySet`, `inlineReadCount` e `inlineReadList` após eliminar a grade inline duplicada.
5. **Erros duplicados sobre `EmptyState`:** deduplicados em `/books`, `/media`, `/bible` e `/collections`.
6. **Truncamento em `Select`:** ajustadas larguras mínimas na toolbar de `/books` e alterado o editor de metas em `/reading` de 3 colunas para 2 colunas (`sm:grid-cols-2`).
7. **Tipografia e tokens legados:** removidos `font-serif`, `reading-feature`, `colors.feature`, `rgba(166, 198, 255, 0.25)`, texto `"papel azul"` e sombras residuais em todas as telas e componentes compartilhados (Web e Mobile).
8. **Polimento em `/login`:** área de clique de `"Esqueci minha senha"` ampliada para `min-h-9` e padding do card **Modo dev local** padronizado em `p-6`.

### Decisões em aberto e escopo

1. **Ícone da marca (`apps/web/src/app/icon.png`):** ainda exibe o fundo azul do tema anterior na sidebar, cabeçalho mobile e `/login`. Mantido inalterado intencionalmente por se tratar de decisão de produto/marca em aberto desde o PR #92.
2. **Escopo da validação visual local:** o preview local rodou com a API (`localhost:8080`) offline — portanto, shell, navegação, temas Claro/Escuro, responsividade, modais, painéis expansíveis e estados vazios/erro foram validados ao vivo; fluxos autenticados com dados populados são cobertos pelos testes unitários, contratos de smoke preservados e pelo job `Web smoke with Firebase emulators` no CI. (No modo offline sem API local, `/account` exibe o badge neutro `"Sincronizando"` enquanto tenta consultar `/v1/me`.)

## Critério de aceite cumprido

1. Todas as etapas (Fase 0 + Telas 1–8 + Polimento Geral) implementadas usando apenas `DESIGN_TOKENS` e componentes `shadcn/ui` (Web) / primitivos compartilhados (Mobile).
2. Inspeção visual concluída em todas as 12 rotas em **Desktop (`1440×900`)** e **Mobile (`390×844`)**, nos temas **Claro** e **Escuro**, com zero overflow horizontal e zero erros JS/React.
3. `pnpm lint`, `pnpm format:check`, `typecheck`, `test`, `pnpm web:build:hosting`, `pnpm api:generate` (diff check), `gofmt` e `go vet ./...` verdes.
