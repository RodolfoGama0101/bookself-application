# Plano de redesenho do Bookself

## Diagnóstico

O Bookself já tem temas claro, escuro e sistema, uma escala cobalto e componentes de interface para Web e Expo. Os valores CSS da Web são mantidos à parte dos tokens usados pelo Expo. Na navegação atual, a conta fica no cabeçalho da Web e na barra de abas nativa. Os painéis da Bíblia, da estante e do catálogo usam superfícies de peso semelhante, o que dificulta identificar a ação principal de cada tela.

## Direção visual

O Bookself usa azul como identidade de uma biblioteca pessoal. O azul-marinho enquadra o conteúdo de destaque, o cobalto orienta ações e o azul-gelo marca navegação e filtros selecionados. Capas e pôsteres mantêm as cores do catálogo. O andamento aparece em números tabulares e barras de progresso, com rótulos que acompanham as cores de status.

| Referência   | Cor       | Aplicação                         |
| ------------ | --------- | --------------------------------- |
| Papel azul   | `#F3F7FF` | Fundo do tema claro               |
| Cobalto      | `#234CD4` | Ações e foco no tema claro        |
| Azul-gelo    | `#E7EFFF` | Seleção e superfícies secundárias |
| Azul-marinho | `#102657` | Painel editorial do tema claro    |
| Azul-luz     | `#78AAFF` | Ações no tema escuro              |
| Tinta azul   | `#081327` | Fundo do tema escuro              |

A hierarquia mantém Lora nos títulos editoriais da Web, Open Sans nos controles web e as fontes do sistema no Expo. Títulos e campos ficam alinhados à esquerda. A escala começa em 4, 8, 12 e 16 para controles e chega a 24 e 32 para separação de blocos. Painéis, controles e filtros usam raios próprios da sua função.

## Redesenho por tela

| Tela         | Web                                                                                                                                          | Expo                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Início       | Painel azul-marinho com a atividade a retomar, capa e ação principal acima do resumo, da atividade e dos livros recentes.                    | Painel de leitura com atalho para o plano ou a estante, seguido dos indicadores e leituras recentes.                       |
| Bíblia       | Plano em destaque, índice de livros separado da grade de capítulos e contagem junto às ações do plano.                                       | Cabeçalho editorial, progresso do plano, lista de livros rolável e painel de capítulos com foco na ação de marcar leitura. |
| Livros       | Estante com faixa de métricas, filtros e acervo guiado pelas capas. Cadastro e edição ganham painéis identificáveis.                         | Cabeçalho com contagem e ação de adicionar, busca e formulário no fluxo rolável e progresso por item.                      |
| Mídias       | Controle Explorar e Minha lista, busca próxima aos filtros e cartões com espaço reservado para pôsteres e capas.                             | Mesma hierarquia entre explorar e salvar. Filtros por tipo, busca, resultados e ações de progresso com os padrões nativos. |
| Conta        | Painel de sessão e preferências em áreas próprias, com acesso, criação de conta e opções de desenvolvimento disponíveis conforme o ambiente. | Sessão, sincronização, aparência e saída agrupadas separadamente.                                                          |
| Autenticação | Na rota de conta, formulário de entrada ou cadastro com alternância explícita e feedback próximo aos campos.                                 | Tela dedicada com marca, entrada, cadastro, demonstração e restauração de sessão.                                          |

Na Web, a navegação lateral no desktop dá lugar à barra inferior em telas menores. A conta e os controles de tema e sincronização continuam acessíveis. No Expo, a barra mantém as cinco áreas com ícone, texto e indicação de aba ativa.

## Ordem de implementação

1. Centralizar cores, superfícies, foco e geometria nos tokens compartilhados. Projetar as variáveis CSS da Web a partir da mesma paleta usada pelo Expo.
2. Aplicar os tokens à navegação, cabeçalhos, botões, campos, cartões, progresso e feedback. Manter texto e ícones nos estados de seleção, conclusão, atenção e erro.
3. Redesenhar Início e Bíblia, que concentram os dados de progresso. Aplicar a mesma linguagem à estante, ao catálogo, à conta e à autenticação.
4. Conferir carregamento, vazio, sem resultados, erro, sincronização pendente, sessão expirada e confirmação destrutiva nos fluxos que exibem esses estados.
5. Rodar lint, formatação, tipagem e testes. Revisar a Web em larguras compacta e desktop, nos dois temas. Conferir teclado, ampliação, rolagem de formulários e grade de capítulos no dispositivo.

## Critérios de aceite

- Cada tela oferece um ponto de entrada claro e mantém acessíveis as ações atuais, incluindo links de retomada, filtros, paginação e edição.
- Os pares de texto do tema atingem pelo menos 4,5:1. Indicadores de foco e limites de campos que identificam o controle atingem pelo menos 3:1 sobre a superfície correspondente.
- A navegação, os diálogos e os formulários mantêm rótulos, estado selecionado e retorno de foco aplicável. As listas preservam paginação e carregamento de capas conforme a área visível.
- A entrega pode ser validada em demonstração. A validação de autenticação e sincronização remotas usa o ambiente já configurado pelo projeto.
