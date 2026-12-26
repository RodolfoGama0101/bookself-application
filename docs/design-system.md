# Design System do Bookself — Papel Neutro + Tinta & Verde-Musgo

O sistema visual do Bookself prioriza **simplicidade, clareza e consistência** entre **Web Desktop**, **Web Mobile** e **Mobile Native (Expo)**. Superfícies neutras com bordas finas (`1px`) deixam o protagonismo para o conteúdo — livros, capítulos da Bíblia e mídias — e reservam o verde-musgo exclusivamente para progresso e conclusão.

Os tokens compartilhados ficam em [design-tokens.ts](../packages/shared/src/design-tokens.ts), e a reconstrução gradual por tela é acompanhada no [plano de redesenho](./redesign-plan.md).

## Paleta e temas

| Token                 | Claro     | Escuro    | Uso                                               |
| --------------------- | --------- | --------- | ------------------------------------------------- |
| `background`          | `#FAFAFA` | `#09090B` | Fundo principal calmo e neutro                    |
| `foreground`          | `#111827` | `#FAFAFA` | Texto principal                                   |
| `card`                | `#FFFFFF` | `#111113` | Superfícies planas com borda hairline `1px`       |
| `surfaceSubtle`       | `#F4F4F5` | `#18181B` | Campos, áreas de apoio e estados de hover         |
| `muted`               | `#EFEFF1` | `#202024` | Trilhas de progresso e superfícies secundárias    |
| `mutedForeground`     | `#52525B` | `#A1A1AA` | Textos de apoio e metadados                       |
| `border`              | `#E4E4E7` | `#27272A` | Divisores e bordas sutis                          |
| `input`               | `#71717A` | `#71717A` | Bordas de campos interativos (`>= 3:1` contraste) |
| `primary`             | `#18181B` | `#FAFAFA` | Ação principal monocromática e nítida             |
| `primaryForeground`   | `#FFFFFF` | `#09090B` | Rótulo sobre ação principal                       |
| `secondary`           | `#F1F1F3` | `#1F1F23` | Navegação ativa e botões secundários              |
| `secondaryForeground` | `#18181B` | `#F4F4F5` | Texto em superfícies selecionadas                 |
| `success`             | `#15803D` | `#4ADE80` | Progresso, capítulos lidos e metas concluídas     |
| `successSubtle`       | `#DCFCE7` | `#052E16` | Fundo suave de confirmação e conclusão            |
| `successForeground`   | `#14532D` | `#86EFAC` | Texto sobre superfícies de conclusão              |
| `warning`             | `#B45309` | `#F59E0B` | Atenção ou leitura pausada                        |
| `destructive`         | `#DC2626` | `#F87171` | Erros e ações destrutivas                         |
| `info`                | `#0369A1` | `#38BDF8` | Avisos informativos                               |
| `ring`                | `#18181B` | `#D4D4D8` | Indicador visível de foco                         |

## Tipografia

Uma única família tipográfica limpa em toda a aplicação, reduzindo ruído visual:

- **Web:** **Plus Jakarta Sans** (`@fontsource-variable/plus-jakarta-sans`) para títulos, corpo, controles e números tabulares (classe `.font-metric` aplica `font-sans tabular-nums`).
- **Mobile Native (Expo):** fonte nativa do sistema (`SF Pro` no iOS / `Roboto` no Android) com a mesma escala de tamanhos, pesos e `fontVariant: ['tabular-nums']`.

| Papel                   | Tamanho / Linha   | Peso | Uso                                 |
| ----------------------- | ----------------- | ---- | ----------------------------------- |
| `displayLg`             | `32 px / 40 px`   | 600  | Título principal no Desktop         |
| `displayLgMobile`       | `24 px / 32 px`   | 600  | Título principal no Mobile          |
| `headlineLg`            | `26 px / 34 px`   | 600  | Títulos de destaque                 |
| `headlineMd`            | `20 px / 28 px`   | 600  | Cabeçalhos de seção                 |
| `headlineSm`            | `18 px / 26 px`   | 600  | Subtítulos                          |
| `titleLg` / `Md`        | `16 / 15 px`      | 600  | Títulos de cartões e diálogos       |
| `bodyLg` / `Md` / `Sm`  | `16 / 14 / 12 px` | 400  | Textos, descrições e metadados      |
| `labelLg` / `Md` / `Sm` | `14 / 12 / 11 px` | 500  | Números tabulares, badges e rótulos |

## Raios, espaçamento e layout

- **Raios (`DESIGN_TOKENS.radius`):** `sm: 6px`, `md: 8px` (botões e inputs), `lg: 12px` (cards e diálogos), `xl: 16px`, `full: 9999px` (pills e barras de progresso).
- **Layout (`DESIGN_TOKENS.layout`):** `sidebarWidth: 224px`, `maxContentWidth: 960px` (`max-w-4xl`), `minTouchTarget: 48px`.
- **Sombras:** visual flat — bordas `1px solid border` no lugar de sombras elevadas.

## Navegação unificada (Web Desktop = Web Mobile = Mobile Native)

- **Web Desktop (`lg:` ≥ 1024 px):** barra lateral fixa de **224 px** com a marca Bookself no topo, 4 links principais (**Início**, **Bíblia**, **Livros**, **Mídias**), grupo secundário (**Coleções**, **Leitura**, **Família**) após divisor e **Conta** no rodapé. Conteúdo centralizado em `max-w-4xl`.
- **Web Mobile/Tablet (`< 1024 px`):** cabeçalho compacto `h-14` com marca e atalhos sutis para **Coleções**, **Leitura** e **Família**, além de barra inferior fixa com 5 destinos (**Início**, **Bíblia**, **Livros**, **Mídias**, **Conta**) e alvos mínimos de `52 px` de altura.
- **Mobile Native (Expo):** barra inferior nativa com as mesmas 5 abas (**Início**, **Bíblia**, **Livros**, **Mídias**, **Conta**), fundo limpo, alvos mínimos de **48 × 48 px** e navegação _push_ nativa para **Coleções**, **Leitura**, **Família** e **Vitrine**.

## Princípios de interface

1. **Simplicidade progressiva:** cada tela prioriza uma única tarefa principal; recursos secundários ficam acessíveis em modais, gavetas ou abas sob demanda.
2. **Hierarquia por espaço e tipografia:** evite empilhar caixas dentro de caixas ou repetir rótulos decorativos em caixa alta (`ALL CAPS`).
3. **Acessibilidade garantida por teste:** contraste WCAG 2.2 AA (`>= 4,5:1` para texto e `>= 3:1` para foco e bordas de campos) nos temas Claro e Escuro, validado em [accessibility.test.ts](../packages/shared/src/accessibility.test.ts).
4. **Validação por tela no navegador:** toda tela reconstruída é verificada em Desktop (`1440×900`) e Mobile (`390×844`), nos temas Claro e Escuro, sem overflow horizontal.

## Paletas curadas (Claro e Escuro)

Além do tema clássico **Papel Neutro** (`papel`), o Bookself oferece 4 paletas opcionais em `COLOR_THEMES` (`packages/shared/src/design-tokens.ts`), todas com versões Clara e Escura validadas automaticamente em **WCAG 2.2 AA** (`>= 4,5:1` texto, `>= 3:1` foco/campos):

| ID       | Nome                | Primária (Claro / Escuro) | Fundo (Claro / Escuro) | Atmosfera                                    |
| :------- | :------------------ | :------------------------ | :--------------------- | :------------------------------------------- |
| `papel`  | **Papel Neutro**    | `#18181B` / `#FAFAFA`     | `#FAFAFA` / `#09090B`  | Clássico monocromático com verde-musgo       |
| `indigo` | **Tinta & Cobalto** | `#1D4ED8` / `#60A5FA`     | `#F8FAFC` / `#080E1A`  | Editorial luminoso alinhado à marca Bookself |
| `sage`   | **Sálvia Botânica** | `#1B5E42` / `#6EE7B7`     | `#F6F9F7` / `#0A120E`  | Orgânico e sereno para leitura prolongada    |
| `amber`  | **Âmbar & Linho**   | `#8C431B` / `#F5B762`     | `#FAF7F2` / `#110D0A`  | Livraria acolhedora com luz suave            |
| `plum`   | **Ameixa Nocturna** | `#6336B0` / `#C4B5FD`     | `#F9F8FC` / `#0E0A14`  | Crepuscular para literatura, séries e cinema |

## Linguagem de movimento

As animações em `apps/web/src/app/globals.css` usam a curva editorial `cubic-bezier(0.22, 1, 0.36, 1)` e respeitam `prefers-reduced-motion: reduce`:

- **Troca de tema/paleta:** crossfade suave temporário (`.theme-transitioning`).
- **Transição de rotas e abas:** `.animate-page-enter`, `.animate-tab-panel` e indicador de aba animado (`.tab-indicator-active`).
- **Modais, sheets e popovers:** `.animate-overlay-fade`, `.animate-dialog-surface`, `.animate-sheet-surface` e `.animate-popover-surface`.
- **Controles e feedback:** pop suave em `Checkbox`, spring leve em `Switch`, `.animate-banner-enter` em avisos, micro-escala em capas e brilho discreto (`.progress-sheen`) em barras de progresso ativas (`0 < % < 100`).

### Carregamento de capas

As capas reservam suas dimensões desde a primeira renderização. Na Web, as imagens são solicitadas quando chegam a 160 px da área visível e o navegador escolhe a variante para a densidade da tela. No Mobile, as listas montam os itens próximos à área visível, e o Expo Image guarda as imagens em memória e em disco.

A política compartilhada em `packages/shared/src/cover-images.ts` aceita origens HTTPS de capas do Google Livros, Open Library, TMDB, TVmaze, Cinemeta, IMDb e iTunes. URLs ausentes, indisponíveis ou de origens fora da lista exibem a capa tipográfica e o título salvo.
