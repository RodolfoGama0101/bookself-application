# ADR 0007 — Catálogo de mídias ao vivo com coalescing e fallback

- **Status:** Aceito
- **Data:** 2026-12-25
- **Contexto:** `MEL-40` (`docs/improvements-roadmap.md`)

## Contexto

A busca e descoberta de filmes e séries depende de APIs públicas externas sujeitas a latência variável, rate limits e indisponibilidade temporária. Não é viável espelhar catálogos globais inteiros no Firestore Always Free.

## Decisão

1. Consultar provedores externos ao vivo exclusivamente pela API Go (`GET /v1/media/discover` e `GET /v1/media/search`), mantendo chaves (`TMDB_API_KEY`, `GOOGLE_BOOKS_API_KEY`) apenas no backend.
2. Aplicar cadeia ordenada de **fallback**:
   - Filmes: TMDB (`pt-BR`), Cinemeta, IMDb, iTunes BR/US.
   - Séries: TMDB (`pt-BR`), TVMaze.
3. Utilizar **cache em memória** por instância (TTL de 10 min para busca, 15 min para descoberta, limite de 100 entradas) e **request coalescing** (`singleflight`) com limites de concorrência, timeout por consulta (9s) e por provedor (1,5s), além de `io.LimitReader` nas respostas externas.
4. Atribuir claramente `source` nos cards e diferenciar lista vazia legítima de falha de provedor (`502 upstream_error`).

## Consequências

- **Positivas:** zero custo de armazenamento no Firestore para catálogos externos, proteção contra rajadas de buscas idênticas e degradação graciosa entre provedores.
- **Trade-off:** o cache é local por instância do Cloud Run (não compartilhado entre réplicas).
