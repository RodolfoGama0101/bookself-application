# ADR 0003 — Web estática no Firebase Hosting

- **Status:** Aceito
- **Data:** 2026-12-25
- **Contexto:** `MEL-40` (`docs/improvements-roadmap.md`)

## Contexto

O frontend Web (`apps/web`) é uma SPA autenticada que consome a API Go via HTTPS (`Authorization: Bearer <Firebase ID Token>`), sem necessidade de Server-Side Rendering (SSR) dinâmico por usuário. Manter um servidor Node.js/Next.js separado ou depender de planos externos aumentaria a superfície operacional e o risco de cobrança.

## Decisão

1. Publicar `apps/web` como **exportação estática** (`NEXT_OUTPUT_MODE=export`, `images: { unoptimized: true }`) copiada para `infra/firebase/public` via `scripts/build-web-hosting.mjs`.
2. Servir o artefato estático pelo **Firebase Hosting** (plano Spark: 10 GB storage, 10 GB/mês transferência), com headers de segurança (CSP, HSTS, COOP, `X-Frame-Options`, `X-Content-Type-Options`) e políticas de cache distintas para HTML, `_next/static/**`, `manifest.webmanifest` e `sw.js`.
3. Usar finos Server Components `page.tsx` para exportar `metadata` estático por rota, mais `robots.ts`, `sitemap.ts` e `manifest.ts` com `export const dynamic = 'force-static'`.

## Consequências

- **Positivas:** custo zero, CDN global do Firebase, zero cold start no frontend, paridade total entre `web-smoke` no emulador de Hosting e produção.
- **Trade-off:** rotas com parâmetros dinâmicos usam query strings (`/vitrine?id=...`, `/books?book=...`) em vez de SSR dinâmico.
