# Design System do Bookself — Editorial Cobalt

O sistema visual **Editorial Cobalt** do Bookself combina superfícies de leitura em papel azul de baixo brilho com tipografia literária serifada, corpo humanista e numerais monoespaçados tabulares. Os tokens compartilhados entre Web e Expo ficam em [design-tokens.ts](../packages/shared/src/design-tokens.ts), e a aplicação por tela é descrita no [plano de redesenho](./redesign-plan.md).

## Paleta e temas

| Token                 | Claro     | Escuro    | Uso                                              |
| --------------------- | --------- | --------- | ------------------------------------------------ |
| `background`          | `#F3F7FF` | `#081327` | Papel azul / tinta azul de fundo                 |
| `foreground`          | `#122344` | `#EFF5FF` | Texto principal                                  |
| `card`                | `#FFFFFF` | `#0F1E37` | Cartões, diálogos e painéis                      |
| `surfaceSubtle`       | `#EAF1FD` | `#142643` | Áreas internas, campos e informações de apoio    |
| `border`              | `#D9E4FA` | `#273C60` | Divisores e bordas sutis                         |
| `primary`             | `#234CD4` | `#78AAFF` | Cobalto / azul-luz para ações e progresso        |
| `primaryForeground`   | `#FFFFFF` | `#081327` | Rótulo sobre ação principal                      |
| `secondary`           | `#E7EFFF` | `#182E59` | Azul-gelo para navegação e filtros ativos        |
| `secondaryForeground` | `#102657` | `#BDDAFF` | Texto em superfícies selecionadas                |
| `success`             | `#0D7A6E` | `#2DD4BF` | Verde-petróleo de conclusão e constância         |
| `successSubtle`       | `#E3F6F3` | `#134E4A` | Fundo suave para conclusão                       |
| `successForeground`   | `#0A5E55` | `#5EEAD4` | Texto em badges e alertas de conclusão           |
| `feature`             | `#102657` | `#152C5D` | Azul-marinho para painéis editoriais de destaque |
| `featureAccent`       | `#A6C6FF` | `#A6C6FF` | Controles e progresso sobre o painel de destaque |
| `ring`                | `#234CD4` | `#9BC2FF` | Foco visível e interação com campos              |

O verde-petróleo (`#0D7A6E` / `#2DD4BF`) sinaliza conclusão, o âmbar indica atenção ou pausa e o vermelho identifica erros e ações destrutivas. A interface combina essas cores com texto, estado semântico e ícones.

A Web converte os tokens compartilhados em variáveis CSS no documento. O Expo consome os mesmos valores pelo `MobileThemeProvider`, além das métricas de layout (`sidebarWidth: 260`, `minTouchTarget: 48`, `maxContentWidth: 1280`) e da escala tipográfica em `DESIGN_TOKENS`.

## Tipografia e escala editorial

- **Títulos editoriais:** **Literata** (`@fontsource-variable/literata`, com fallback para Lora e Georgia) na Web e serifas nativas no Expo.
- **Corpo e UI:** **Open Sans** (`@fontsource-variable/open-sans`) na Web e fontes do sistema no Expo.
- **Métricas, capítulos, páginas e cronômetro:** **JetBrains Mono** (`@fontsource-variable/jetbrains-mono`) com `tabular-nums` (classe `.font-metric` na Web e `fontVariant: ['tabular-nums']` no Mobile).

| Papel                   | Família        | Tamanho / Linha (Web) | Peso | Uso                                  |
| ----------------------- | -------------- | --------------------- | ---- | ------------------------------------ |
| `displayLg`             | Literata       | `40 px / 48 px`       | 600  | Títulos principais no Desktop        |
| `displayLgMobile`       | Literata       | `28 px / 36 px`       | 600  | Títulos principais no Mobile         |
| `headlineLg`            | Literata       | `32 px / 40 px`       | 600  | Títulos de destaque intermediário    |
| `headlineMd`            | Literata       | `24 px / 32 px`       | 600  | Cabeçalhos de seção e marca          |
| `headlineSm`            | Literata       | `20 px / 28 px`       | 600  | Subtítulos editoriais                |
| `titleLg` / `Md`        | Open Sans      | `18 / 16 px`          | 600  | Títulos de cartões e diálogos        |
| `bodyLg` / `Md` / `Sm`  | Open Sans      | `16 / 14 / 12 px`     | 400  | Textos, descrições e metadados       |
| `labelLg` / `Md` / `Sm` | JetBrains Mono | `14 / 12 / 11 px`     | 500  | Métricas tabulares, badges e rótulos |

## Navegação e Shell (Web e Mobile)

- **Web Desktop (`lg:` ≥ 1024 px):** barra lateral fixa de **260 px** com a marca Bookself no topo, seis links principais (**Início**, **Bíblia**, **Livros**, **Mídias**, **Coleções**, **Leitura**) e rodapé utilitário com status de sincronização (`ApiStatusBadge`), seletor de tema (`Claro` / `Escuro` / `Sistema`) e acesso à **Conta**.
- **Web Mobile/Tablet (`< 1024 px`):** cabeçalho compacto com marca, atalhos para **Coleções** e **Leitura**, status de sincronização e alternância de tema, além de barra inferior fixa com 5 destinos (**Início**, **Bíblia**, **Livros**, **Mídias**, **Conta**) e alvos mínimos de `48 px`.
- **Mobile Expo:** barra inferior nativa com 5 abas (**Início**, **Bíblia**, **Livros**, **Mídias**, **Conta**), alvos mínimos de toque de **48 × 48 px** em botões, campos, caixas de seleção, interruptores e itens de aba, e navegação _push_ nativa (`slide_from_right`) para **Coleções** e **Leitura & Metas**.

## Acessibilidade

A preferência Claro, Escuro ou Sistema é aplicada antes da hidratação na Web. O Expo integra a preferência do usuário com o esquema de cores nativo. Os testes automatizados em [accessibility.test.ts](../packages/shared/src/accessibility.test.ts) garantem contraste mínimo WCAG 2.2 AA (`4,5:1` para texto, incluindo `#0D7A6E` sobre `#FFFFFF` e `#F3F7FF`, e `3:1` para foco e bordas de campos) nos dois temas. A validação dos fluxos interativos segue o [guia de acessibilidade](./accessibility.md).

### Carregamento de capas

As capas reservam suas dimensões desde a primeira renderização. Na Web, as imagens são solicitadas quando chegam a 160 px da área visível e o navegador escolhe a variante para a densidade da tela. No Mobile, as listas montam os itens próximos à área visível, e o Expo Image guarda as imagens em memória e em disco.

A política compartilhada em `packages/shared/src/cover-images.ts` aceita as origens HTTPS de capas do Google Livros, Open Library, TMDB, TVmaze, Cinemeta, IMDb, iTunes e Deezer. Links HTTP antigos desses provedores são carregados via HTTPS. Se uma variante menor falhar, o cliente tenta a URL original. URLs ausentes, indisponíveis ou de origens fora da lista exibem a capa tipográfica e o título salvo. A URL cadastrada permanece no item.

Na [issue #24](https://github.com/RodolfoGama0101/bookself-application/issues/24), os componentes anteriores (`e3afe25`) e atuais foram comparados em Chromium a 390 × 844 px com DPR 2 e cache frio. Cada lista tinha 50 itens, com JPEGs sintéticos nas dimensões das variantes dos provedores. O servidor simulou 150 ms de latência mais 1,6 Mbit/s por resposta. Os valores abaixo são medianas de três execuções sem rolagem. O tempo começa na montagem da lista e termina quando as capas disponíveis na primeira tela ficam visíveis.

| Lista    | Requisições de capa | Bytes de JPEG      | Capas na primeira tela | CLS atribuído às capas |
| :------- | :------------------ | :----------------- | :--------------------- | :--------------------- |
| Estante  | 11 → 5              | 1,65 MB → 104,8 kB | 1.099 → 383 ms         | 0 → 0                  |
| Catálogo | 11 → 5              | 1,08 MB → 33,3 kB  | 780 → 252 ms           | 0 → 0                  |

A rolagem acionou a busca dos itens distantes. Os testes também cobriram a tentativa com a URL original após uma variante falhar, a exibição do título sem imagem e a ausência de requisições a origens fora da lista.

---
