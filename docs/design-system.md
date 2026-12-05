# Design System do Bookself

A biblioteca visual do Bookself usa azul cobalto para ações, azul-gelo para estados de seleção e azul-marinho para áreas de destaque. O [plano de redesenho](./redesign-plan.md) detalha a aplicação por tela. Os valores de produção estão em [design-tokens.ts](../packages/shared/src/design-tokens.ts).

## Paleta e temas

| Token               | Claro     | Escuro    | Uso                                              |
| ------------------- | --------- | --------- | ------------------------------------------------ |
| `background`        | `#F3F7FF` | `#081327` | Tela e área de leitura                           |
| `foreground`        | `#122344` | `#EFF5FF` | Texto principal                                  |
| `card`              | `#FFFFFF` | `#0F1E37` | Cartões, diálogos e painéis                      |
| `surfaceSubtle`     | `#EAF1FD` | `#142643` | Áreas internas e informações de apoio            |
| `primary`           | `#234CD4` | `#78AAFF` | Ação principal e progresso                       |
| `primaryForeground` | `#FFFFFF` | `#081327` | Rótulo sobre ação principal                      |
| `secondary`         | `#E7EFFF` | `#182E59` | Navegação e filtros ativos                       |
| `feature`           | `#102657` | `#152C5D` | Painel de retomada e cabeçalho de autenticação   |
| `featureAccent`     | `#A6C6FF` | `#A6C6FF` | Controles e progresso sobre o painel de destaque |
| `ring`              | `#234CD4` | `#9BC2FF` | Foco e interação com campos                      |

O verde-petróleo sinaliza conclusão, o âmbar indica atenção ou pausa e o vermelho identifica erros e ações destrutivas. A interface combina essas cores com texto, estado semântico e ícones quando cabível.

A Web converte os tokens compartilhados em variáveis CSS no documento. O Expo lê os mesmos valores pelo `MobileThemeProvider`. A geração do manifesto do Expo usa o cobalto definido em `app.json` para a abertura do aplicativo e o ícone adaptativo.

## Tipografia e componentes

- Lora compõe os títulos editoriais da Web. Open Sans compõe controles, descrições e dados. As fontes da Web são empacotadas localmente. O Expo usa as famílias nativas para conteúdo e controles e serifas da plataforma nos títulos.
- Títulos ficam entre 30 e 48 px na Web e usam 32 pt no Expo. Metadados e números usam uma escala mais compacta, com alinhamento tabular para progresso e contagens.
- Os raios dos tokens partem de 8 px e chegam a 20 px para painéis. Barras de progresso e filtros usam formas arredondadas para facilitar o reconhecimento.
- Cabeçalhos, campos, botões, cartões, alertas, estados vazios e barras de progresso formam os componentes base. A mesma semântica de progresso, confirmação e seleção é adaptada aos controles de cada plataforma.
- Na Web, a navegação fica na lateral a partir de 1024 px e na base em telas menores. No Expo, Início, Bíblia, Livros, Mídias e Conta aparecem como cinco abas identificadas por texto e ícone.

## Acessibilidade

A preferência Claro, Escuro ou Sistema é aplicada antes da hidratação na Web. O Expo integra a preferência do usuário com o esquema de cores nativo. Os testes de contraste verificam os pares de texto, foco, bordas dos campos e o painel de destaque nos dois temas. A validação dos fluxos interativos segue o [guia de acessibilidade](./accessibility.md).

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
