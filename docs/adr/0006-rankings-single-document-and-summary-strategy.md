# ADR 0006 — Rankings em documento único e estratégia de `rankSummary`

- **Status:** Aceito
- **Data:** 2026-12-25
- **Contexto:** `MEL-15` / `MEL-40` (`docs/improvements-roadmap.md`)

## Contexto

Os usuários mantêm rankings anuais (ex.: `book_2026`, `movie_2026`) e de todos os tempos (`book_all_time`, `movie_all_time`). Armazenar cada entrada como subdocumento separado causaria N+1 leituras ao abrir o ranking.

## Decisão

1. Armazenar cada ranking completo em um **único documento** (`users/{uid}/rankings/{rankingId}`) com o array `entries` ordenado de `1..N`, carregando a tela inteira em **1 read**.
2. Manter `mediaItems/{itemId}.rankSummary` desnormalizado para exibir selos (`#1 · 2026`, `#3 Geral`) na estante sem reads extras.
3. Limitar operações de escrita e reordenação para respeitar o orçamento do Cloud Firestore Always Free (evitando explosão de escritas em listas grandes) e garantir que `reading.CreateSession` / `DeleteSession` usem `tx.Update` seletivo sem sobrescrever `rankSummary`.

## Consequências

- **Positivas:** carregamento em 1 read no ranking e 0 reads extras na estante para exibir badges de colocação.
- **Trade-off:** exclusões de itens da estante ou mudanças de status fora de `completed` precisam limpar referências correspondentes nos documentos de ranking afetados.
