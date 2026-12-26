# ADR 0002 — Remoção do NativeWind e adoção de `StyleSheet.create` + `useThemedStyles` no Mobile

- **Status:** Aceito
- **Data:** 2026-12-25
- **Contexto:** `MEL-34` (`docs/improvements-roadmap.md`)

## Contexto

O app Mobile (`apps/mobile`) incluía `nativewind` v4, `tailwindcss` e o plugin Babel/Metro `withNativeWind`. Na prática, `apps/mobile/tailwind.config.js` não mapeava `DESIGN_TOKENS` e havia apenas **3 usos** de `className=` em todo o aplicativo (`button.tsx`, `card.tsx` e `settings-group.tsx`), com todo o restante estilizado via objetos de estilo dinâmicos ligados ao `useMobileTheme()`.

## Decisão

1. Remover `nativewind`, `tailwindcss`, `tailwind.config.js` e `global.css` de `apps/mobile`.
2. Simplificar `babel.config.js` e `metro.config.js` para as configurações padrão do Expo SDK 53.
3. Padronizar estilos dinâmicos em `StyleSheet.create` combinado com o hook `useThemedStyles` (`apps/mobile/src/lib/use-themed-styles.ts`), consumindo exclusivamente `DESIGN_TOKENS` via `useMobileTheme()`.

## Consequências

- **Positivas:** menos overhead no Babel/Metro, menor tempo de build, bundle mais enxuto e 100% de aderência à fonte única de tokens em `@bookself/shared`.
- **Trade-off:** estilos de utilitário Tailwind não estão disponíveis no Mobile (mas já não eram utilizados).
