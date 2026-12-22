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
| **Tela 5** | Mídias                                                                      | `/media` alternando Minha lista e Explorar                  | `(tabs)/media`                                          | Pendente  |
| **Tela 6** | Conta                                                                       | `/account` agrupada (perfil, tema, atalhos, sessão)         | `(tabs)/account`                                        | Pendente  |
| **Tela 7** | Coleções & Vitrine                                                          | `/collections`, `/vitrine`                                  | `/collections`, `/collection/[id]`                      | Pendente  |
| **Tela 8** | Leitura & Metas + Legais                                                    | `/reading`, `/termos`, `/privacidade`                       | `/reading`                                              | Pendente  |

## O que já foi desenvolvido (Fase 0 + Telas 1–4)

> Este trabalho parte da base `shadcn/ui` e da política mobile-first já integradas em `main` (PR #91).

### Fase 0 — Fundação e Shell

- **Tokens e contraste:** `packages/shared/src/design-tokens.ts` e `packages/shared/src/design-tokens.test.ts` reescritos para **Papel Neutro + Tinta & Verde-Musgo** (temas Claro e Escuro) e validados por WCAG 2.2 AA.
- **Tipografia:** removidas `Literata`, `Open Sans` e `JetBrains Mono`; adotada `@fontsource-variable/plus-jakarta-sans` em `apps/web/package.json`, `apps/web/src/app/layout.tsx`, `apps/web/tailwind.config.ts` e `apps/web/src/app/globals.css`.
- **Shell Web e Mobile:** reconstruídos `apps/web/src/components/app-shell.tsx` (sidebar `224px` + conteúdo `max-w-4xl` no desktop, header `h-14` + barra inferior de 5 abas no mobile) e `apps/web/src/components/web-auth-gate.tsx`; atualizados `apps/mobile/app/_layout.tsx` e `apps/mobile/app/(tabs)/_layout.tsx`.
- **Primitivos flat:** ajustados `card`, `button`, `input`, `select`, `page-header`, `dialog`, `stat-card` e `empty-state` na Web, além de `page-header`, `card`, `input`, `empty-state` e `screen` no Mobile.
- **Limpeza de cores legadas:** substituídos hexes do _Editorial Cobalt_ em `theme-visual-picker.tsx`, `apps/mobile/app/(tabs)/account.tsx`, `consistency-heatmap.tsx`, `mobile-consistency-heatmap.tsx`, `collection-mosaic.tsx`, `mobile-collection-mosaic.tsx`, `reminders.ts` e `auth.tsx`.
- **Previsibilidade de env vars:** adicionado `.trim()` em `isFirebaseAuthConfigured()` (`apps/web/src/lib/firebase.ts`).
- **Documentação:** atualizados `AGENTS.md`, `docs/design-system.md` e este plano.

### Tela 1 — Autenticação

- **Arquivos:** `apps/web/src/app/login/page.tsx` e `apps/mobile/app/auth.tsx`.
- **Mudanças:** layout centrado em coluna única (`max-w-[400px]`) com card flat; removidos split-screen hero azul-marinho, header curvo escuro, citações editoriais, sombras pesadas e callout com `ShieldCheck`.
- **Redução de bundle Web:** `/login` caiu de `11.4 kB` para `9.05 kB`.

### Tela 2 — Início

- **Arquivos:** `apps/web/src/app/page.tsx`, `apps/mobile/app/(tabs)/index.tsx` e remoção de `apps/web/src/components/dashboard-resume.tsx` (mantidos `apps/web/src/lib/dashboard-resume.ts` e `dashboard-resume.test.ts`).
- **Mudanças:** 3 blocos focados — faixa única de métricas (`4` colunas no desktop / `2×2` no mobile), **Leitura bíblica de hoje** e **Lendo agora** (com atalhos discretos para **Coleções** e **Leitura & Metas** no Mobile).
- **Redução de bundle Web:** `/` caiu de `14.2 kB` para `8.1 kB` (**-43%**).

### Tela 3 — Bíblia

- **Arquivos:** `apps/web/src/app/bible/page.tsx`, `apps/web/src/components/bible/create-plan-dialog.tsx` e `apps/mobile/app/(tabs)/bible.tsx`.
- **Mudanças:** removidos hero escuro (`feature`), `rgba` azul hardcoded, fonte Georgia serif, 66 mini barras de progresso e grade inline duplicada no Mobile; opções secundárias de ciclo, cronograma, histórico mensal e notas ficam sob demanda (_progressive disclosure_).
- **Redução de bundle Web:** `/bible` caiu de `23.3 kB` para `18.1 kB` (após consolidação de chunks compartilhados com a Tela 4).

### Tela 4 — Livros

- **Arquivos:** `apps/web/src/app/books/page.tsx` e `apps/mobile/app/(tabs)/books.tsx`.
- **Mudanças:** removidos os 4 KPI cards separados na Web; formulários de criação e edição movidos para `Dialog` (`shadcn/ui`); toolbar simplificada e alternador Grade/Lista oculto no mobile; deduplicado alerta de erro sobre o `EmptyState` de erro; barras de progresso em verde-musgo. No Mobile, ação `+ Novo livro` (`testID="book-new"`) movida para o `PageHeader`, removendo botões duplicados (`Coleções`/`Leitura`) e FAB com sombra.

## Como continuar (Telas 5–8 — próximo PR)

Cada tela deve seguir o mesmo ritual: planejar isoladamente, implementar Web + Mobile usando `DESIGN_TOKENS` e `shadcn/ui`, validar no navegador (Desktop + Mobile, Claro + Escuro) e rodar toda a suíte de verificações.

| Etapa      | Arquivos Web                                                                                                                                                                                                                                                          | Arquivos Mobile                                                                                                                     | Foco de simplificação                                                                                                                 |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| **Tela 5** | `apps/web/src/app/media/page.tsx`, `apps/web/src/components/media/recommended-discoveries-strip.tsx`                                                                                                                                                                  | `apps/mobile/app/(tabs)/media.tsx`                                                                                                  | Remover os 4 KPI cards, simplificar alternância **Minha lista** / **Explorar**, limpar filtros e deixar ações secundárias sob demanda |
| **Tela 6** | `apps/web/src/app/account/page.tsx`, `apps/web/src/components/account/theme-visual-picker.tsx`                                                                                                                                                                        | `apps/mobile/app/(tabs)/account.tsx`                                                                                                | Agrupar perfil, aparência, atalhos e sessão em cards flat; remover texto legado `"papel azul"` e badge azul `"Offline"`               |
| **Tela 7** | `apps/web/src/app/collections/page.tsx`, `apps/web/src/app/vitrine/page.tsx`, `apps/web/src/components/collections/collection-mosaic.tsx`                                                                                                                             | `apps/mobile/app/collections.tsx`, `apps/mobile/app/collection/[id].tsx`, `apps/mobile/src/components/mobile-collection-mosaic.tsx` | Unificar estética flat neutra, alinhar hierarquia de coleções/vitrine e remover classes `font-serif` legadas                          |
| **Tela 8** | `apps/web/src/app/reading/page.tsx`, `apps/web/src/components/reading/focus-timer-card.tsx`, `apps/web/src/components/reading/consistency-heatmap.tsx`, `apps/web/src/app/termos/page.tsx`, `apps/web/src/app/privacidade/page.tsx`, `apps/web/src/app/not-found.tsx` | `apps/mobile/app/reading.tsx`, `apps/mobile/src/components/reading/mobile-consistency-heatmap.tsx`                                  | Alinhar timer de foco, mapa de consistência, metas e páginas legais/erro ao sistema minimalista                                       |

## Estratégia de testes e validação

### Comandos obrigatórios (antes de abrir/atualizar PR)

```bash
pnpm lint
pnpm format:check            # no Windows, validar ao menos os arquivos tocados com npx --no-install prettier --check <arquivos>
pnpm typecheck
pnpm test
pnpm web:build:hosting
```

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

Ao refatorar as telas, manter estes seletores, rótulos e textos intactos:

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

### Validação visual no navegador (ritual por tela)

1. Viewports: **Desktop (`1440×900`)** e **Mobile (`390×844`)**.
2. Temas: **Claro** e **Escuro**.
3. Checagens: `document.documentElement.scrollWidth <= window.innerWidth` (zero overflow horizontal), zero erros JS no console, contraste, alinhamento, alvos de toque confortáveis (no mobile: ícones do header `40×40px`, barra inferior `min-h-[52px]`) e interações principais (abas, modais, painéis expansíveis, estados de erro/vazio).

### Subir a Web localmente em Modo dev local (sem alterar `.env.local`)

No Windows PowerShell, passar `""` para uma variável de ambiente a remove e faz o Next.js recarregar `apps/web/.env.local`. Use um espaço único (`" "`) — combinado com o `.trim()` em `apps/web/src/lib/firebase.ts` — para desabilitar o Firebase Auth apenas na sessão atual:

```powershell
$env:NEXT_PUBLIC_USE_FIREBASE_EMULATORS="false"; $env:NEXT_PUBLIC_FIREBASE_API_KEY=" "; $env:NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=" "; $env:NEXT_PUBLIC_FIREBASE_PROJECT_ID=" "; pnpm --filter @bookself/web dev
```

Depois, abra `http://localhost:3000/login` e entre via **Modo dev local** (`dev-user`).

## Achados técnicos, ajustes aplicados e pendências conhecidas

### Ajustes descobertos e corrigidos durante a validação visual

1. **Fallback do `.env.local` no PowerShell:** adicionado `.trim()` em `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` e `NEXT_PUBLIC_FIREBASE_PROJECT_ID` (`apps/web/src/lib/firebase.ts`) para permitir preview em modo dev local com `" "` sem tocar em `.env.local`.
2. **Truncamento no `ThemeVisualPicker` (desktop):** descrições truncavam com reticências (`"Superfície clara ne..."`); trocado `truncate` por `leading-snug` em `apps/web/src/components/account/theme-visual-picker.tsx`.
3. **Botão espremido no `<Alert>` offline (mobile `390px`):** como `<Alert>` envolve `children` em um `div` interno, classes `flex` no container externo não quebravam linha. Adicionado wrapper interno `flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between` com botão `w-full shrink-0 sm:w-auto` em `/`, `/bible` e `/books`.
4. **Variáveis não usadas em `apps/mobile/app/(tabs)/bible.tsx`:** após remover a grade inline duplicada, `pnpm lint` apontou `inlinePct`, `inlineTodaySet`, `inlineReadCount` e `inlineReadList`; todas foram removidas.
5. **Erro duplicado em `/books`:** removido o `<Alert>` superior quando `books.length === 0` e o estado já mostra o `EmptyState` de erro.
6. **Truncamento na ordenação de `/books` (desktop):** `"Atualizados recentemente"` truncava em `sm:w-48`; ajustadas as larguras mínimas dos controles da toolbar (`sm:min-w-[210px]` busca, `sm:min-w-[200px]` ordenação, `sm:min-w-[165px]` coleção).

### Decisões em aberto e pendências menores (não bloqueantes)

1. **Ícone da marca (`apps/web/src/app/icon.png`):** ainda exibe o fundo azul do tema anterior na sidebar, cabeçalho mobile e `/login`. **Decisão pendente:** manter ou substituir por ícone neutro/monocromático alinhado à paleta Papel Neutro.
2. **Deduplicação de erro em `/bible`:** quando `plans.length === 0 && queries.plans.status === 'error'`, a tela ainda renderiza o `<Alert>` superior e o `<EmptyState>` de erro com a mesma mensagem/botão `"Tentar novamente"` (aplicar o mesmo padrão já feito em `/books`).
3. **Polimentos menores em `/login`:** o link inline `"Esqueci minha senha"` mede `32px` de altura (pode receber área clicável mais confortável) e o card de **Modo dev local** usa `p-4` no mobile contra `p-6` no card principal.
4. **Resíduos visuais em telas pendentes (Telas 5–8):** texto `"papel azul"` e badge azul `info` (`"Offline"`) em `/account`; 4 KPI cards em `/media`; classes `font-serif` legadas em páginas ainda não redesenhadas (atualmente renderizadas em `Plus Jakarta Sans` pela configuração do Tailwind, aguardando limpeza estrutural).
5. **Escopo da validação visual local:** o preview no navegador local rodou com a API (`localhost:8080`) offline — portanto, shell, navegação, temas Claro/Escuro, responsividade, modais, painéis expansíveis e estados vazios/erro foram validados ao vivo; os fluxos autenticados com dados populados são cobertos pelos testes unitários, contratos de smoke preservados e pelo job `Web smoke with Firebase emulators` no CI.

## Critério de aceite por tela

1. Planejamento objetivo da tela antes da implementação (1 foco principal, estados vazio/erro/carregamento).
2. Implementação usando apenas `DESIGN_TOKENS` e componentes `shadcn/ui` (Web) / primitivos compartilhados (Mobile).
3. Inspeção visual no navegador em **Desktop (`1440×900`)** e **Mobile (`390×844`)**, nos temas **Claro** e **Escuro**, com zero overflow horizontal.
4. `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` e `pnpm web:build:hosting` verdes.
