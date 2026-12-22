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
| **Tela 2** | Início                                                                      | `/` focado em continuar lendo + leitura do dia              | `(tabs)/index`                                          | Pendente  |
| **Tela 3** | Bíblia                                                                      | `/bible` direto com progresso, hoje, livro e capítulos      | `(tabs)/bible`                                          | Pendente  |
| **Tela 4** | Livros                                                                      | `/books` com busca, filtros simples e cadastro em modal     | `(tabs)/books`                                          | Pendente  |
| **Tela 5** | Mídias                                                                      | `/media` alternando Minha lista e Explorar                  | `(tabs)/media`                                          | Pendente  |
| **Tela 6** | Conta                                                                       | `/account` agrupada (perfil, tema, atalhos, sessão)         | `(tabs)/account`                                        | Pendente  |
| **Tela 7** | Coleções & Vitrine                                                          | `/collections`, `/vitrine`                                  | `/collections`, `/collection/[id]`                      | Pendente  |
| **Tela 8** | Leitura & Metas + Legais                                                    | `/reading`, `/termos`, `/privacidade`                       | `/reading`                                              | Pendente  |

## Critério de aceite por tela

1. Planejamento objetivo da tela antes da implementação (1 foco principal, estados vazio/erro/carregamento).
2. Implementação usando apenas `DESIGN_TOKENS` e componentes `shadcn/ui` (Web) / primitivos compartilhados (Mobile).
3. Inspeção visual no navegador em **Desktop (`1440×900`)** e **Mobile (`390×844`)**, nos temas **Claro** e **Escuro**, com zero overflow horizontal.
4. `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` e `pnpm web:build:hosting` verdes.
