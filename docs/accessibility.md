# Acessibilidade — Bookself (Web e Mobile)

Este documento descreve os padrões de acessibilidade adotados no Bookself com referência na **WCAG 2.2 nível AA**, as verificações automatizadas existentes e o roteiro de validação manual nos fluxos principais.

---

## 1. Padrões Implementados

### Navegação e Foco (Web)

- **Skip link**: [AppShell](../apps/web/src/components/app-shell.tsx) inclui o link `Pular para o conteúdo` apontando para `#conteudo-principal` no `<main tabIndex={-1}>`.
- **Foco visível global**: [globals.css](../apps/web/src/app/globals.css) aplica contorno padrão `2px solid rgb(var(--ring))` com `outline-offset: 2px` em `:where(a, button, summary, [role='button'], [tabindex]:not([tabindex='-1'])):focus-visible`.
- **Link de conta nomeado em qualquer largura**. A navegação apresenta o rótulo visual `Conta` e descreve a sessão com `getAccountLinkLabel` em desktop e viewports compactas.
- **Ícones decorativos**: ícones de navegação e botões com texto usam `aria-hidden="true"`.

### Formulários, Filtros e Avaliações

- **Painel de edição de livros**: em [books-page-client.tsx](../apps/web/src/components/books/books-page-client.tsx) e `BookDetailSheet`, a edição usa diálogo/gaveta Radix (`Dialog`) que recebe foco ao abrir, fecha com `Escape` (quando não está salvando) e devolve o foco ao acionador de origem (ou ao container da página se o item não existir mais).
- **Diálogos de confirmação**: [ConfirmDialog](../apps/web/src/components/ui/confirm-dialog.tsx) usa `role="alertdialog"`, `aria-modal="true"`, trap de `Tab`/`Shift+Tab`, fechamento por `Escape` e devolução de foco ao acionador.
- **Avaliação por estrelas**: [StarRating](../apps/web/src/components/ui/star-rating.tsx) expõe `role="group"` com resumo da nota atual (`Sem avaliação` ou `N de 5 estrelas`), `aria-pressed` por estrela, rótulo singular/plural via `getRatingStarLabel` e alvos de toque de `32×32px` (`h-8 w-8`, acima do mínimo de `24×24px` da WCAG 2.2 SC 2.5.8).
- **Grupos de filtro e alternadores**: seletores de status, tipo, visualização e testamento usam `role="group"` com `aria-label` e `aria-pressed` nos botões.
- **Campos de busca**: inputs de pesquisa usam `type="search"` e `aria-label` explícito.

### Indicadores de Progresso e Leitura Bíblica

- **Web (`Progress`)**: [progress.tsx](../apps/web/src/components/ui/progress.tsx) exige `label: string` e expõe `role="progressbar"`, `aria-label`, `aria-valuemin={0}`, `aria-valuemax={100}`, `aria-valuenow` e `aria-valuetext`.
- **Mobile (`ProgressBar`)**: [progress-bar.tsx](../apps/mobile/src/components/ui/progress-bar.tsx) exige `label: string` e expõe `accessible`, `accessibilityRole="progressbar"`, `accessibilityLabel` e `accessibilityValue`.
- **Capítulos da Bíblia (Web e Mobile)**:
  - Na Web, os botões de capítulo usam `aria-pressed` e `aria-label` padronizado por `getChapterButtonLabel` (`"<Livro>, capítulo <N>"`).
  - No Mobile, cada capítulo usa `accessibilityRole="checkbox"`, `accessibilityState={{ checked, disabled }}` e altura mínima de `44pt`; o modal de capítulos usa `accessibilityViewIsModal` e botão fechar `44×44pt`.
- **Chips e cards interativos no Mobile**: [FilterChip](../apps/mobile/src/components/ui/filter-chip.tsx), [ThemeToggle](../apps/mobile/src/components/ui/theme-toggle.tsx), cards de livro na Bíblia e sugestões do Google Books expõem `accessibilityRole`, `accessibilityLabel` e `accessibilityState` adequados.

---

## 2. Contraste de Cores (Temas Claro e Escuro)

- Todos os pares semânticos de texto (`>= 4.5:1`) e anel de foco não-textual (`>= 3.0:1`) definidos em `DESIGN_TOKENS` e nas 5 paletas curadas de `COLOR_THEMES` (`packages/shared/src/design-tokens.ts`) são verificados automaticamente para os temas `light` e `dark`.
- No tema padrão **Papel Neutro**, a ação principal escura (`#18181B` com texto `#FFFFFF` no claro; `#FAFAFA` com texto `#09090B` no escuro), o destaque verde-musgo (`#15803D` / `#4ADE80`), o foco e as bordas dos campos cumprem contraste WCAG 2.2 AA nos dois temas.

---

## 3. Verificações Automatizadas

| Verificação                         | Arquivo                                                                                      | Escopo                                                                                                              |
| :---------------------------------- | :------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| Contraste WCAG AA e helpers de nome | [accessibility.test.ts](../packages/shared/src/accessibility.test.ts)                        | Luminância, razão de contraste nos temas claro e escuro, rótulos de conta, estrelas e capítulos e parser JSX        |
| Auditoria JSX Web                   | [a11y-audit.test.ts](../apps/web/src/lib/a11y-audit.test.ts)                                 | `<Button size="icon">` nomeado, `<button type>`, `<Input>/<Select>/<Textarea>` rotulados, `<img alt>`, `<Progress>` |
| Auditoria JSX Mobile                | [a11y-audit.test.ts](../apps/mobile/src/lib/a11y-audit.test.ts)                              | `accessibilityRole` em `<Pressable>` e `label` obrigatório em `<ProgressBar>`                                       |
| Tipagem estrita                     | `apps/web/src/components/ui/progress.tsx` e `apps/mobile/src/components/ui/progress-bar.tsx` | Exigem `label` em tempo de compilação em todos os indicadores de progresso                                          |

---

## 4. Checklist de Validação Manual (Dispositivo / Navegador)

As verificações automatizadas cobrem nomes acessíveis, semântica JSX, contratos de tipagem e contraste de tokens. A validação interativa com leitor de tela, teclado completo e zoom real permanece **pendente de execução em navegador e aparelhos/emuladores**:

| Fluxo  | Teclado Web (Tab, Shift+Tab, Enter, Escape) | Zoom 200% (Web) | Contraste Claro/Escuro em Tela | TalkBack (Android) | VoiceOver (iOS) |
| :----- | :------------------------------------------ | :-------------- | :----------------------------- | :----------------- | :-------------- |
| Conta  | Pendente                                    | Pendente        | Pendente                       | Pendente           | Pendente        |
| Livros | Pendente                                    | Pendente        | Pendente                       | Pendente           | Pendente        |
| Bíblia | Pendente                                    | Pendente        | Pendente                       | Pendente           | Pendente        |
| Mídias | Pendente                                    | Pendente        | Pendente                       | Pendente           | Pendente        |
