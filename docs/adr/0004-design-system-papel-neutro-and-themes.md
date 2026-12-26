# ADR 0004 — Design system Papel Neutro e paletas curadas

- **Status:** Aceito
- **Data:** 2026-12-25
- **Contexto:** `MEL-40` (`docs/improvements-roadmap.md`)

## Contexto

O visual anterior (_Editorial Cobalt_) utilizava fundos azulados saturados, três famílias tipográficas concorrentes e navegação divergente entre Web e Mobile.

## Decisão

1. Adotar o sistema visual **Papel Neutro + Tinta & Verde-Musgo** (`#FAFAFA`/`#09090B`, bordas hairline `1px`, ação `#18181B`/`#FAFAFA`, destaque de progresso `#15803D`/`#4ADE80`) como tema padrão.
2. Disponibilizar 4 paletas curadas opcionais (`indigo`, `sage`, `amber`, `plum`) em `COLOR_THEMES` (`packages/shared/src/design-tokens.ts`), fonte única de verdade para Web e Mobile.
3. Unificar a tipografia (`Plus Jakarta Sans` na Web; fonte do sistema no Mobile com `tabular-nums`) e a navegação principal em 5 destinos (**Início**, **Bíblia**, **Livros**, **Mídias**, **Conta**), com rotas secundárias (**Coleções**, **Leitura**, **Família**, **Vitrine**).
4. Validar automaticamente contraste **WCAG 2.2 AA** (`>= 4.5:1` texto, `>= 3:1` foco/bordas) nos dois modos (Claro e Escuro) para todas as paletas via `packages/shared/src/accessibility.test.ts`.

## Consequências

- **Positivas:** menor ruído visual, paridade total entre Web e Mobile, troca instantânea de tema sem flash (via `THEME_INIT_SCRIPT`) e acessibilidade verificada em CI.
- **Trade-off:** novas cores ou superfícies exigem atualização e validação nos tokens compartilhados.
