# Bookself Design System — Cerulean Minimal

Guia oficial de identidade visual, tokens semânticos, componentes e padrões de UX/UI para **Web (`apps/web`)** e **Mobile (`apps/mobile`)**, com fonte única de verdade em [`packages/shared/src/design-tokens.ts`](../packages/shared/src/design-tokens.ts).

---

## 1. Princípios de Design

1. **Minimalismo Funcional**: cada superfície, borda e cor possui propósito claro; evitamos ruído visual, gradientes pesados e sombras exageradas.
2. **Clareza Tipográfica e Numérica**: hierarquia limpa baseada em escala bem definida e uso consistente de `tabular-nums` para contadores, porcentagens e páginas.
3. **Conforto Prolongado de Leitura**: fundos neutros frios suaves no tema claro (`#F8FAFC`) e azul-marinho profundo no tema escuro (`#0B1120`) em vez de preto absoluto (`#000000`), reduzindo fadiga visual.
4. **Consistência Multiplataforma**: Web e Mobile compartilham a mesma paleta semântica, estados visuais (`getStatusTone`) e anatomia de componentes.

---

## 2. Paleta de Cores (Azul Cobalto & Complementares)

A identidade parte do **Azul Cobalto (`#2563EB`)** combinado com **neutros Slate frios** e **cores complementares** disciplinadas:

- **Azul Cobalto (`primary`)**: ação principal, navegação ativa, barras de progresso e marca.
- **Ocean Sky (`info` / `accent`)**: informações auxiliares, séries e detalhes secundários em harmonia análoga.
- **Seafoam Teal (`success`)**: conclusão de livros/capítulos, status online e confirmações.
- **Warm Amber (`warning`)**: complemento direto do azul no círculo cromático — reservado exclusivamente para _streaks_ de leitura, estrelas de avaliação e status _Pausado_.
- **Soft Crimson (`destructive`)**: erros de validação, exclusão e status _Abandonado_.

### Escala da Marca (Brand Cobalt)

| Token | Hex       | Uso Principal                      |
| :---- | :-------- | :--------------------------------- |
| `50`  | `#EDF3FF` | Superfícies secundárias (Light)    |
| `100` | `#DBEAFE` | Realces sutis                      |
| `200` | `#BFDBFE` | Bordas ativas suaves               |
| `300` | `#93C5FD` | Texto secundário sobre azul (Dark) |
| `400` | `#60A5FA` | Focus ring e hover primário (Dark) |
| `500` | `#3B82F6` | Cor primária principal (Dark)      |
| `600` | `#1D4ED8` | Cor primária principal (Light)     |
| `700` | `#1E40AF` | Hover primário (Light)             |
| `800` | `#1E3A8A` | Texto sobre `secondary` (Light)    |
| `900` | `#172554` | Superfícies secundárias (Dark)     |
| `950` | `#0F1B3D` | Realces profundos                  |

### Tokens Semânticos — Tema Claro vs Tema Escuro

| Token                 | Tema Claro (Hex / HSL)       | Tema Escuro (Hex / HSL)    | Aplicação Semântica                              |
| :-------------------- | :--------------------------- | :------------------------- | :----------------------------------------------- |
| `background`          | `#F7F8FA` / `220 20% 97.5%`  | `#0A0F1C` / `223 47% 7.5%` | Fundo base das páginas e telas                   |
| `foreground`          | `#101828` / `221 43% 11%`    | `#F3F6FA` / `214 32% 96%`  | Texto principal (contraste WCAG AAA)             |
| `card`                | `#FFFFFF` / `0 0% 100%`      | `#111827` / `221 39% 11%`  | Superfície elevada de cartões e modais           |
| `surfaceSubtle`       | `#F0F3F8` / `218 33% 96%`    | `#162033` / `219 40% 14%`  | Painéis internos e áreas de destaque leve        |
| `muted`               | `#EEF2F6` / `214 29% 95%`    | `#1E293B` / `217 33% 17%`  | Trilhos de progresso e fundos neutros            |
| `mutedForeground`     | `#5C6B80` / `215 16% 43%`    | `#94A3B8` / `215 20% 65%`  | Metadados, legendas e placeholders (WCAG AA)     |
| `primary`             | `#1D4ED8` / `224 76% 48%`    | `#3B82F6` / `217 91% 60%`  | Botões principais, foco, tabs ativas e progresso |
| `primaryForeground`   | `#FFFFFF` / `0 0% 100%`      | `#0A0F1C` / `223 47% 7.5%` | Texto/ícones sobre `primary` (WCAG AA)           |
| `secondary`           | `#EDF3FF` / `220 100% 96.5%` | `#172554` / `224 57% 21%`  | Chips ativos suaves e botões secundários         |
| `secondaryForeground` | `#1E3A8A` / `224 64% 33%`    | `#93C5FD` / `212 96% 78%`  | Texto sobre `secondary`                          |
| `accent`              | `#E0F2FE` / `204 94% 94%`    | `#0C4A6E` / `202 80% 24%`  | Realces complementares frios                     |
| `accentForeground`    | `#0369A1` / `201 96% 32%`    | `#7DD3FC` / `199 95% 74%`  | Texto sobre `accent`                             |
| `border`              | `#E2E7EF` / `217 29% 91%`    | `#1E293B` / `217 33% 17%`  | Divisores e contornos sutis                      |
| `input`               | `#CBD4E1` / `215 27% 84%`    | `#334155` / `215 25% 27%`  | Bordas de campos de formulário                   |
| `ring`                | `#1D4ED8` / `224 76% 48%`    | `#60A5FA` / `213 94% 68%`  | Anel de foco acessível (`focus-visible`)         |
| `success`             | `#0F766E` / `175 77% 26%`    | `#2DD4BF` / `172 66% 50%`  | Estado concluído e API online                    |
| `successSubtle`       | `#CCFBF1` / `167 85% 89%`    | `#134E4A` / `176 61% 19%`  | Fundo de badges de conclusão                     |
| `warning`             | `#B45309` / `32 91% 37%`     | `#F59E0B` / `38 92% 50%`   | Streak diário, estrelas e status pausado         |
| `warningSubtle`       | `#FEF3C7` / `48 96% 89%`     | `#451A03` / `26 90% 14%`   | Fundo de badges de destaque/aviso                |
| `destructive`         | `#DC2626` / `0 72% 51%`      | `#F87171` / `0 91% 71%`    | Erros, exclusões e status abandonado             |
| `destructiveSubtle`   | `#FEE2E2` / `0 93% 94%`      | `#450A0A` / `0 75% 15%`    | Fundo de alertas de erro                         |
| `info`                | `#0369A1` / `201 96% 32%`    | `#38BDF8` / `199 89% 60%`  | Informações neutras e catálogos de séries        |
| `infoSubtle`          | `#E0F2FE` / `204 94% 94%`    | `#0C4A6E` / `202 80% 24%`  | Fundo de badges informativos                     |

---

## 3. Tipografia, Espaçamento e Geometria

- **Família Serif (Títulos Editoriais e Livros)**: `Lora` (`@fontsource-variable/lora` empacotada localmente) com fallback para `Georgia, "Iowan Old Style", "Palatino Linotype", serif`, aplicada em cabeçalhos de página, títulos de livros e nomes dos livros da Bíblia.
- **Família Sans (Interface e Dados Numéricos)**: `Open Sans` (`@fontsource-variable/open-sans` empacotada localmente) com fallback para `ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` (sem dependência de rede em builds Docker).
- **Escala Tipográfica**:
  - **Título de Página**: `24px–30px` (`text-2xl sm:text-3xl`), `font-bold`, `tracking-[-0.02em]`.
  - **Título de Cartão**: `16px–18px` (`text-base sm:text-lg`), `font-semibold`, `tracking-[-0.01em]`.
  - **KPI / Métrica**: `30px–48px`, `font-bold`, `tabular-nums`.
  - **Corpo**: `14px` (`text-sm`), altura de linha confortável (`leading-relaxed`).
  - **Metadados / Rótulos**: `12px` (`text-xs`), `font-medium`.
- **Border Radius**:
  - Controles (`Button`, `Input`, `Select`, tiles de capítulos): `8px–10px` (`rounded-lg`).
  - Cartões (`Card`) e painéis internos: `16px` (`rounded-2xl`).
  - Modais / Bottom Sheets: `24px` (`rounded-t-3xl`).
  - Chips, Badges e Progress Bars: `9999px` (`rounded-full`).

---

## 4. Catálogo de Componentes

| Componente         | Web (`apps/web/src/components/`)             | Mobile (`apps/mobile/src/components/ui/`) | Função                                                                              |
| :----------------- | :------------------------------------------- | :---------------------------------------- | :---------------------------------------------------------------------------------- |
| `Card`             | `ui/card.tsx`                                | `card.tsx`                                | Contêiner principal com borda sutil e fundo elevado                                 |
| `Button`           | `ui/button.tsx`                              | `button.tsx`                              | Variantes `default/primary`, `secondary`, `soft`, `outline`, `ghost`, `destructive` |
| `Badge`            | `ui/badge.tsx`                               | `badge.tsx`                               | Selos semânticos (`success`, `warning`, `destructive`, `info`, `muted`)             |
| `Progress`         | `ui/progress.tsx`                            | `progress-bar.tsx`                        | Indicador linear com tons semânticos                                                |
| `Input` / `Select` | `ui/input.tsx`, `select.tsx`, `textarea.tsx` | `input.tsx`                               | Campos com altura >= 40px e foco azul claro/escuro                                  |
| `StatCard`         | `ui/stat-card.tsx`                           | Grid 2×2 em `(tabs)/index.tsx`            | Métrica KPI com ícone em contêiner suave                                            |
| `PageHeader`       | `ui/page-header.tsx`                         | Cabeçalhos das abas                       | Título, descrição, contagem e ações primárias                                       |
| `EmptyState`       | `ui/empty-state.tsx`                         | `empty-state.tsx`                         | Estado vazio amigável com ícone e orientação clara                                  |
| `Alert`            | `ui/alert.tsx`                               | Banner inline semântico                   | Feedback de erro, sucesso ou informação                                             |
| `BookCover`        | `book-cover.tsx`                             | `MobileBookCover` em `books.tsx`          | Capa de livro 2:3 com efeito de lombada e fallback tipográfico                      |
| `ThemeToggle`      | `theme-toggle.tsx`                           | `theme-toggle.tsx`                        | Alternância instantânea Claro / Escuro / Sistema                                    |

---

## 5. UX, Acessibilidade e Navegação

- **Troca de Tema sem Flash (FOUC-free)**: na Web, um script síncrono no `<head>` aplica `.dark` antes da hidratação de acordo com `localStorage` (`bookself.theme.v1`) ou `prefers-color-scheme`; no Mobile, o `MobileThemeProvider` integra NativeWind (`useColorScheme`) e propaga tokens semânticos diretamente para `Tabs`, `StatusBar`, `TextInput`, `Ionicons` e `<Modal>`.
- **Navegação Responsiva**:
  - **Web**: barra superior fixa com efeito _glassmorphism_ e barra de navegação inferior fixa em viewports `< md` para uso ergonômico com o polegar.
  - **Mobile**: navegação por 4 abas (`Início`, `Bíblia`, `Livros`, `Mídias`) com ícones `Ionicons` e alternador de tema acessível em todas as telas no cabeçalho.
- **Alvos de Toque**: botões e chips possuem altura mínima de `36px–44px` e feedback tátil/visual claro.
- **Contraste WCAG 2.2 AA**: no tema escuro, `primaryForeground` usa `#0A0F1C` sobre `primary` (`#3B82F6`), atingindo razão `5.20:1` (em vez de `3.68:1` com `#FFFFFF`), validada automaticamente em `packages/shared/src/accessibility.test.ts`. Veja detalhes em [accessibility.md](./accessibility.md).
