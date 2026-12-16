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

A hierarquia adota **Literata** nos títulos editoriais da Web (serifas nativas no Expo), **Open Sans** nos controles web (fontes do sistema no Expo) e **JetBrains Mono** com algarismos tabulares (`tabular-nums`) em métricas, capítulos, páginas e cronômetro. Títulos e campos ficam alinhados à esquerda. A escala começa em 4, 8, 12 e 16 para controles e chega a 24 e 32 para separação de blocos. Painéis, controles e filtros usam raios próprios da sua função.

## Redesenho por tela _(Concluído — Editorial Cobalt)_

| Tela         | Web                                                                                                                                       | Expo                                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Início       | Painel azul-marinho com sequência diária persistida, leitura bíblica do dia, citação em destaque e atividade a retomar acima do resumo.   | Painel de leitura com sequência diária, leitura bíblica do dia, citação em destaque e atalho para plano ou estante.       |
| Bíblia       | Plano em destaque com Leitura de Hoje, índice de livros, grade de capítulos, notas/versículos em destaque e contagem junto às ações.      | Cabeçalho editorial, Leitura de Hoje, grade tátil de capítulos, notas e versículos em destaque.                           |
| Livros       | Estante com faixa de métricas, filtros, Citações & Notas, incremento rápido de páginas e painéis identificáveis de cadastro/edição.       | Cabeçalho com contagem, Citações & Notas, incremento rápido, scanner ISBN e fluxo rolável com progresso por item.         |
| Mídias       | Controle Explorar e Minha lista, herói "Assistindo agora" com `+1 ep`, Descobertas Recomendadas e cartões com pôsteres/capas.             | Mesma hierarquia entre explorar e salvar, avanço rápido `+1 ep`, Descobertas Recomendadas e ações com padrões nativos.    |
| Coleções     | Grade com mosaico 2×2 de capas, progresso por coleção e vitrine pública compartilhável (`/vitrine`).                                      | Grade com mosaico 2×2 de capas, progresso, curadoria mista e gestão de vitrine compartilhável.                            |
| Leitura      | Cronômetro de foco ao vivo integrado a `/reading`, heatmap de constância, marcos de leitura e registro de sessões/metas.                  | Cronômetro de foco ao vivo, heatmap de constância, marcos e histórico sincronizado com a API Go.                          |
| Conta        | Painel de sessão, Modo Leitura Confortável, seletores visuais de tema, lembretes, exportação e exclusão permanente da conta.              | Sessão, aparência, Modo Leitura Confortável, lembretes locais, importação CSV, exportação e exclusão permanente da conta. |
| Autenticação | Tela dividida editorial em `/login` com alternância Entrar / Criar conta, login Google, recuperação de senha e feedback junto aos campos. | Tela dedicada em `/auth` com cabeçalho curvo azul-marinho, e-mail/senha, login Google, recuperação e aviso de sessão.     |

Na Web, a navegação lateral no desktop dá lugar à barra inferior em telas menores. A conta e os controles de tema e sincronização continuam acessíveis. No Expo, a barra mantém as cinco áreas com ícone, texto e indicação de aba ativa, com rotas secundárias em _push_ nativo para Coleções e Leitura & Metas.

## Ordem de implementação

1. Centralizar cores, superfícies, foco e geometria nos tokens compartilhados (`packages/shared/src/design-tokens.ts`). Projetar as variáveis CSS da Web a partir da mesma paleta usada pelo Expo.
2. Aplicar os tokens à navegação, cabeçalhos, botões, campos, cartões, progresso e feedback. Manter texto e ícones nos estados de seleção, conclusão, atenção e erro.
3. Redesenhar Início, Bíblia e Leitura & Metas, seguidos por Livros, Mídias, Coleções, Conta e Autenticação.
4. Conferir carregamento, vazio, sem resultados, erro, sincronização pendente, sessão expirada e confirmação destrutiva nos fluxos que exibem esses estados.
5. Rodar lint, formatação, tipagem, testes automatizados e smoke tests com Firebase Emulators.

## Critérios de aceite

- Cada tela oferece um ponto de entrada claro e mantém acessíveis as ações atuais, incluindo links de retomada, filtros, paginação e edição.
- Os pares de texto do tema atingem pelo menos 4,5:1. Indicadores de foco e limites de campos que identificam o controle atingem pelo menos 3:1 sobre a superfície correspondente.
- A navegação, os diálogos e os formulários mantêm rótulos, estado selecionado e retorno de foco aplicável. As listas preservam paginação e carregamento de capas conforme a área visível.
- A autenticação, a sincronização e os fluxos end-to-end são validados contra a Firebase Emulator Suite no CI e em testes locais reproduzíveis.
