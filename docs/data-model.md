# Modelagem de Dados — Cloud Firestore

Toda a persistência fica isolada sob `users/{uid}/...` e é acessada **exclusivamente pela API Go** via Admin SDK. As regras do cliente em `infra/firebase/firestore.rules` negam acesso direto para evitar bypass de validação e explosão de leituras.

---

## 1. Estrutura de Coleções

```text
users/{uid}
├── (documento raiz do usuário)
├── stats/summary
├── mediaItems/{itemId}
├── bookQuotes/{quoteId}
├── collections/{collectionId}
├── rankings/{rankingId}
├── consumptionLogs/{logId}
├── biblePlans/{planId}
├── bibleActivity/{planId}_{yyyy-mm}
├── bibleNotes/{noteId}
├── familyMembers/{memberUid}
├── familyInvites/{code}
└── idempotencyKeys/{opHash}
```

Coleções raiz auxiliares:

```text
sharedCollections/{shareId}
familyInvites/{code}
```

### `users/{uid}`

Perfil e preferências básicas do usuário (`GET /v1/me` e `PATCH /v1/me`).

- `displayName`: `string` (`0..80`, editável em `PATCH /v1/me`; quando omitido no perfil inicial, usa o nome do token Firebase verificado)
- `email`: `string` (proveniente do token Firebase verificado; nunca sintetizado com domínio falso)
- `timezone`: identificador IANA editável em `PATCH /v1/me`. Contas sem preferência usam `America/Sao_Paulo`.
- `preferences`: `{ theme: "system" | "light" | "dark", locale: "pt-BR" | "en-US", bibleTranslation: "ARC" | "ARA" | "NVI" | "NTLH", comfortableReading: boolean, showHomeStreak: boolean, dailyBibleReminderEnabled: boolean, dailyBibleReminderTime: "HH:MM", weeklyGoalsSummaryEnabled: boolean, weeklyGoalsSummaryDay: 0..6, weeklyGoalsSummaryTime: "HH:MM" }` (padrões: `comfortableReading: false`, `showHomeStreak: true`, `dailyBibleReminderEnabled: false`, `dailyBibleReminderTime: "08:00"`, `weeklyGoalsSummaryEnabled: false`, `weeklyGoalsSummaryDay: 0`, `weeklyGoalsSummaryTime: "19:00"`)
- `activeBiblePlanId`: `string | null` (plano bíblico ativo autoritativo da conta, mantido em sincronia transacional com `stats/summary.bible.activePlanId`)
- `readingGoal` (opcional): `{ metric: "pages" | "sessions" | "books_completed", period: "daily" | "weekly" | "monthly", target: number, active: boolean, updatedAt: timestamp }` — meta simples de leitura persistida no documento raiz da conta (`GET/PUT /v1/reading/goal`) para leitura conjunta com `timezone` em **1 read**.
- `createdAt`, `updatedAt`: `timestamp`

> **Exportação e exclusão da conta**:
>
> - **Exportação versionada (`GET /v1/me/export`)**: consolida perfil, preferências, resumo, `mediaItems` (livros e mídias), `collections`, `consumptionLogs`, `biblePlans` e `bibleActivity` exclusivamente do `uid` autenticado em JSON com `schemaVersion: "1.0.0"`.
> - **Exclusão verificável (`DELETE /v1/me`)**: exige confirmação explícita (`EXCLUIR`) e reautenticação recente (`auth_time` <= 5 min). Remove em lotes todas as subcoleções associadas ao `uid` e o documento raiz `users/{uid}`, verifica que nenhuma coleção restante possui documentos antes de remover o usuário do Firebase Auth e suporta retentativas idempotentes caso a etapa final falhe.

### `users/{uid}/stats/summary`

Documento único de contadores agregados para carregar o Dashboard em **1 read** (`GET /v1/dashboard/summary` via `users.FirestoreSummaryReader`, sem fallback de varredura).

- `books`: `{ total: number, planned: number, inProgress: number, completed: number, pagesReadTotal: number }`
- `media`: `{ total: number, movies: number, series: number, planned: number, inProgress: number, completed: number }`
- `bible`: `{ activePlanId: string | null, activePlanName: string | null, chaptersRead: number, totalChapters: 1189, completedBooks: number, oldTestamentChaptersRead: number, newTestamentChaptersRead: number, bookChapterCounts: Record<string, number>, currentStreakDays: number, longestStreakDays: number, lastReadDate: string | null, recentDays: Record<string, number> }`
- `reading`: `{ currentStreakDays: number, longestStreakDays: number, lastReadDate: string | null, recentDays: Record<string, number>, recentActivity: Array<{ id, kind, title, detail, occurredAt }>, featuredQuote: { text, sourceTitle, sourceAuthor } | null }` (mantido atomicamente em `POST /v1/reading/sessions` para alimentar a sequência diária, a janela de 7 dias, a linha do tempo e a citação em destaque no Início em **1 único read**)
- `timezone`: cópia transacional da preferência da conta. A API usa esse fuso e `lastReadDate` para expirar a sequência no calendário local sem uma leitura adicional. Em disco, `currentStreakDays` guarda o comprimento da sequência até `lastReadDate`, e `recentDays` mantém os últimos dias (podados além de 14 dias) para montar a janela móvel de 7 dias no painel em 1 único read.
- `updatedAt`: `timestamp`

> **Consistência atômica e custo constante (O(1))**: mutações em `mediaItems` (livros e catálogo de mídias) e `biblePlans` executam dentro de transações do Firestore (`RunTransaction`) aplicando deltas incrementais em `stats/summary` e `bibleActivity` na mesma transação, sem re-varrer a estante. Para reconstrução idempotente de agregados legados ou divergentes, execute o comando `reconcile-summaries --uid <uid>` ou `reconcile-summaries --all` no binário da API.

### `users/{uid}/mediaItems/{itemId}`

Entidade polimórfica extensível para **livros**, **filmes** e **séries**.

- Campos comuns:
  - `type`: `"book" | "movie" | "series"`
  - `title`: `string`
  - `titleLower`: `string` (para ordenação/busca legada)
  - `searchTokens`: `string[]` (prefixos normalizados sem acentos de `title` e `author`/`creator` para consulta indexada `array-contains`)
  - `coverUrl`: `string | null`
  - `status`: `"planned" | "in_progress" | "completed" | "paused" | "dropped"`
  - `rating`: `number | null` (`1..5`)
  - `tags`: `string[]`
  - `collectionIds`: `string[]`
  - `notes`: `string`
  - `quotesCount`: `number` (contador agregado de citações em `bookQuotes`, mantido transacionalmente para livros)
  - `rankSummary` (opcional): `{ allTimePosition: number | null, years: Array<{ year: number, position: number }> }` — resumo desnormalizado mantido em transação pelos rankings para exibir marcadores `#1 · 2026` e `#3 Geral` nas listagens com **0 reads extras**.
  - `startedAt`: `timestamp | null`
  - `finishedAt`: `timestamp | null`
  - `createdAt`, `updatedAt`: `timestamp`
- Campo `details` específico por `type`:
  - Quando `type === "book"`:
    - `author`: `string`
    - `isbn`: `string | null`
    - `publisher`: `string | null`
    - `totalPages`: `number`
    - `currentPage`: `number`
    - `format`: `"physical" | "ebook" | "audiobook"`
  - Quando `type === "movie"` / `"series"`: `creator`, `originalTitle`, `releaseYear`, `runtimeMinutes`, `genres`, `totalSeasons`, `totalEpisodes`, `currentSeason`, `currentEpisode`, `externalId` (TMDB / Cinemeta / IMDb / iTunes / TVMaze).

### `users/{uid}/bookQuotes/{quoteId}`

Citações e anotações salvas por livro (`GET/POST /v1/books/{bookId}/quotes` e `DELETE /v1/books/{bookId}/quotes/{quoteId}`).

- `mediaItemId`: `string` (referência ao livro em `mediaItems`)
- `text`: `string` (`1..2000`)
- `page`: `number | null` (`1..50000`)
- `chapter`: `string | null` (`1..120`)
- `note`: `string | null` (`1..1000`)
- `createdAt`, `updatedAt`: `timestamp`

> **Consistência transacional**: criar ou excluir uma citação atualiza `mediaItems/{bookId}.quotesCount` na mesma transação do Firestore; ao excluir o livro, as citações vinculadas em `bookQuotes` são removidas em lotes.

### `users/{uid}/rankings/{rankingId}`

Rankings anuais e de todos os tempos (**Ranking da Vida**), **separados por tipo de mídia** (`book` e `movie`). Cada ranking inteiro vive em um único documento (`book_2026`, `book_all_time`, `movie_2026`, `movie_all_time`) para carregamento em **1 read**.

- `id`: `string` (`<mediaType>_<YYYY>` ou `<mediaType>_all_time`)
- `mediaType`: `"book" | "movie"`
- `scope`: `"year" | "all_time"`
- `year`: `number | null` (`1900..2100` para anual, `null` para `all_time`)
- `entries`: `Array<{ mediaItemId, position, title, creator, coverUrl, rating, sourceYear, note, addedAt, updatedAt }>` (posições contíguas `1..N`; `note` curta de até `280` caracteres para registrar a memória do período; `sourceYear` opcional para preservar de qual ranking anual o item veio ao ser promovido para o Ranking da Vida)
- `createdAt`, `updatedAt`: `timestamp | null`

> **Consistência e desacoplamento**:
>
> - Apenas itens com `status === "completed"` do mesmo `mediaType` podem entrar no ranking.
> - Adicionar, reordenar, editar posição ou remover atualiza o campo `rankSummary` dos itens afetados em `mediaItems` na mesma transação.
> - Remover um item do ranking anual preserva sua presença no Ranking da Vida; excluir o item da estante limpa todas as referências nos rankings em que ele aparece.

### `users/{uid}/collections/{collectionId}`

Estantes e listas personalizadas (ex.: _"Favoritos"_, _"Teologia"_, _"Filmes 2026"_), reutilizáveis por qualquer tipo de mídia (associação muitos-para-muitos via `mediaItems.collectionIds`, até `30` estantes por item).

- `name`: `string` (`1..80`)
- `description`: `string` (`0..300`)
- `status`: `"active" | "archived"` (documentos legados sem `status` são tratados como `"active"`)
- `allowedTypes`: `string[]` (vazio = estante mista aceitando qualquer mídia; caso contrário subconjunto de `["book", "movie", "series"]`)
- `itemCount`: `number` (mantido atomicamente em transação nas operações `PUT/DELETE /v1/collections/{collectionId}/items/{itemId}` e decrementado na mesma transação ao excluir um livro ou mídia associado)
- `previewItems`: `Array<{ id, type, title, coverUrl }>` (até `4` capas recentes mantidas em transação para compor o mosaico 2×2 sem N+1 reads nos cards)
- `shareId`: `string | null` (token opaco gerado em `POST /v1/collections/{collectionId}/share` e limpo ao revogar)
- `sharedAt`: `timestamp | null`
- `createdAt`, `updatedAt`: `timestamp`

> **Ciclo de vida e preservação de itens**:
>
> - **Arquivar (`PATCH /v1/collections/{collectionId}`)**: preserva membros e `itemCount`, bloqueia novas adições com HTTP `409` (`collection_archived`) e permite restauração posterior para `"active"`.
> - **Desassociar (`DELETE /v1/collections/{collectionId}/items/{itemId}`)**: remove apenas a referência `collectionId` do item em `mediaItems` e decrementa `itemCount`, preservando o livro ou mídia intacto na biblioteca.
> - **Excluir estante (`DELETE /v1/collections/{collectionId}`)**: remove o documento da estante, apaga eventual vitrine em `sharedCollections/{shareId}` e limpa a referência `collectionId` de todos os membros em `mediaItems` (em transação única para até 400 membros ou em lotes de 400 antes da exclusão transacional final), preservando todos os livros e mídias do usuário.

### `sharedCollections/{shareId}`

Snapshot público somente leitura de uma estante compartilhada (`POST /v1/collections/{collectionId}/share`, `DELETE /v1/collections/{collectionId}/share` e leitura pública `GET /v1/shared/collections/{shareId}`), armazenado fora de `users/{uid}` para permitir carregamento anônimo em **1 único read** sem expor a estrutura privada do usuário.

- `ownerUid`, `collectionId`: `string` (uso interno para rastreabilidade/limpeza; nunca retornados pela API pública)
- `shareId`: `string` (token aleatório URL-safe com 24 caracteres)
- `name`, `description`: `string`
- `allowedTypes`: `string[]`
- `itemCount`, `completedCount`, `ratedCount`: `number`
- `averageRating`: `number | null`
- `typeCounts`: `{ book, movie, series }`
- `previewItems`: `Array<{ id, type, title, coverUrl }>` (até `4`)
- `items`: `Array<{ id, type, title, subtitle, coverUrl, status, rating, tags }>` (até `50` itens ordenados por atualização; omite intencionalmente `notes`, `uid`, `email` e `collectionIds`)
- `truncated`: `boolean`
- `sharedAt`, `updatedAt`: `timestamp`

> **Privacidade e limpeza automática**: o snapshot nunca inclui notas privadas (`notes`), `email` ou `uid`; ao revogar o compartilhamento (`DELETE /v1/collections/{collectionId}/share`), excluir a coleção (`DELETE /v1/collections/{collectionId}`) ou excluir a conta (`DELETE /v1/me`), o documento em `sharedCollections/{shareId}` é removido no mesmo fluxo transacional/em lote.

### `users/{uid}/consumptionLogs/{logId}`

Histórico transacional de sessões e eventos de leitura para gráficos semanais, comparação de períodos e linha do tempo.

- `mediaItemId`: `string` (referência ao livro em `mediaItems`)
- `bookTitle`, `bookAuthor`: `string` (desnormalizados no registro para evitar leituras N+1 ao listar o histórico)
- `mediaType`: `"book" | "movie" | "series"` (inicialmente `"book"`)
- `kind`: `"reading" | "reread" | "correction" | "edition_change"`
- `source`: `"manual" | "progress_advance" | "timer"`
- `amount`: `number` (positivo em `reading`/`reread`, assinado não nulo em `correction`, `0` em `edition_change`)
- `unit`: `"pages" | "minutes" | "episodes" | "tracks"` (`"pages"` para livros)
- `fromPage`, `toPage`: `number`
- `fromTotalPages`, `toTotalPages`: `number | null` (preenchidos em `edition_change`)
- `durationMinutes`: `number | null` (`1..1440`)
- `completedBook`: `boolean`
- `loggedDate`: `string` (`YYYY-MM-DD` no timezone da conta no instante do registro)
- `timezone`: `string` (preservado no evento para manter datas históricas estáveis após futuras mudanças de fuso)
- `note`: `string` (`0..500`)
- `createdAt`: `timestamp`

> **Consistência transacional, idempotência e invariantes**:
>
> - **Avanço e registro atômicos (`POST /v1/reading/sessions`)**: na mesma transação do Firestore que grava `consumptionLogs/{logId}`, quando `syncBookProgress` está ativo, a API atualiza `mediaItems/{bookId}` (`currentPage`, `totalPages` em `edition_change`, `status`, `startedAt`, `finishedAt`) e aplica o delta em `stats/summary.books`.
> - **Deduplicação de sincronização**: `POST /v1/reading/sessions`, `DELETE /v1/reading/sessions/{sessionId}` e `PUT /v1/reading/goal` validam `Idempotency-Key` em `users/{uid}/idempotencyKeys/{opHash}` dentro da transação.
> - **Totais e séries exatas (`GET /v1/reading/summary`)**: `period.pagesRead` soma `amount` de todos os eventos no intervalo (incluindo correções assinadas e `0` em trocas de edição); `sessionsCount` conta apenas `reading` e `reread`; as séries `daily` e `weekly` (segunda a domingo, recortadas ao intervalo) particionam os mesmos eventos garantindo soma idêntica aos totais do período.

### `users/{uid}/biblePlans/{planId}`

Cada plano/ciclo de leitura bíblica (ex.: _"Leitura Anual 2026"_, _"Novo Testamento"_).

- `name`: `string`
- `planType`: `"free" | "sequential" | "chronological"`
- `status`: `"active" | "completed" | "archived"`
- `startedAt`: `timestamp`
- `finishedAt`: `timestamp | null`
- `completedCount`: `number` (total de capítulos marcados neste plano, `0..1189`)
- `completedChapters`: `Record<string, number[]>` (mapa código do livro → lista ordenada de capítulos lidos, ex.: `{ "GEN": [1, 2, 3], "MAT": [1] }`).
- `lastRead` (opcional): `{ bookCode, chapter, readAt }`. A gravação de progresso (unitária ou em lote via `PUT /v1/bible/plans/{planId}/chapters/batch`) atualiza esse campo com o último capítulo recém-marcado na sequência enviada. Desmarcar esse capítulo limpa a posição. Para planos sem posição registrada, o painel e a leitura guiada sugerem o primeiro capítulo pendente na ordem do plano (`sequential` / `free` na ordem canônica ARC, `chronological` na ordem cronológica de eventos dos 66 livros / 1.189 capítulos).
- `schedule` (opcional): `{ startDate, chaptersPerDay, frequency, daysOfWeek?, catchUpPolicy, pausedAt? }`. Armazenado no próprio documento do plano (preservando leitura em **1 único read**). Controla ritmo diário (`1..30` cap./dia), frequência (`daily`, `weekdays`, `weekends`, `custom` com `daysOfWeek: 0..6`), política de atraso (`recalculate` para recalcular a partir de hoje ou `keep_schedule` para acumular capítulos pendentes) e pausa (`pausedAt` em `YYYY-MM-DD`, que congela a cobrança de dias até a retomada). Planos `sequential` e `chronological` recebem padrão `3 cap./dia` (`daily`, `recalculate`) quando criados sem `schedule` explícito.
  - **Por que armazenar no documento do plano?** A Bíblia possui 66 livros e 1.189 capítulos. Mesmo com todos os capítulos lidos e o calendário configurado, o documento inteiro ocupa ~8 KB (menos de 1% do limite de 1 MiB por documento do Firestore) e permite carregar toda a tela de progresso em **1 único read**.
- `readingHistory.months`: mapa `YYYY-MM` → máscara de dias com atividade. Cada mês usa até 31 bits. A API inicializa o agregado de planos legados na primeira consulta de atividade ou atualização de capítulos, usando as datas registradas.
- `updatedAt`: `timestamp`

#### Ciclo de vida do plano bíblico ativo

- **Criar plano (`POST /v1/bible/plans`)**: define o novo plano como `activeBiblePlanId` e atualiza `stats/summary.bible` na mesma transação.
- **Alternar plano ativo (`PUT /v1/bible/active-plan`)**: valida que o plano existe e não está `archived` (retorna `409 conflict` caso arquivado), persiste `users/{uid}.activeBiblePlanId` e recalcula `stats/summary.bible` atomicamente.
- **Consultar / editar capítulos (`PUT /v1/bible/plans/{planId}/chapters` e `PUT /v1/bible/plans/{planId}/chapters/batch`)**: permite atualizar capítulos de qualquer plano (inclusive em lote multi-livro para concluir a leitura do dia) **sem** alterar `activeBiblePlanId`; só sincroniza `stats/summary.bible` quando o plano editado for o plano ativo vigente. Planos que atingem `1189/1189` passam para `completed` permanecendo ativos até que o usuário troque, arquive ou exclua.
- **Atualizar nome, status ou calendário (`PATCH /v1/bible/plans/{planId}`)**: permite renomear, pausar/retomar/reajustar `schedule`, arquivar ou restaurar o plano. Arquivar preserva o progresso e os documentos `bibleActivity/{planId}_{yyyy-mm}`; se o plano arquivado era o ativo, a transação escolhe um fallback determinístico entre os planos não arquivados (`active` > `completed`, `updatedAt` desc, `startedAt` desc, `id` asc) ou `null`. Restaurar um plano arquivado não rouba o plano ativo atual e só promove o plano restaurado quando `activeBiblePlanId` estiver `null`.
- **Excluir (`DELETE /v1/bible/plans/{planId}`)**: remove permanentemente o plano e todos os documentos associados em `bibleActivity` na mesma transação e reconcilia `activeBiblePlanId` e `stats/summary.bible` (para o fallback ou para `null` / `0` quando não restam planos não arquivados).

### `users/{uid}/bibleActivity/{planId}_{yyyy-mm}`

Documento mensal de atividade bíblica por plano. A consulta acessa diretamente o mês, o plano e o perfil. Quando o mês é omitido, também retorna os últimos sete dias e lê o mês anterior durante os seis primeiros dias do mês.

- `planId`: `string`
- `month`: `string` (`YYYY-MM`)
- `days`: `Record<string, number>` (ex.: `{ "2026-12-03": 4 }` indicando 4 capítulos lidos na data)
- `totalChaptersInMonth`: `number`
- `updatedAt`: `timestamp`

Leituras novas pertencem à data civil da conta no instante em que chegam à API. A virada acontece à meia-noite local, mesmo em fusos com horário de verão. Mudanças de fuso valem para novas leituras e para a data atual da conta. As chaves antigas, inclusive as gravadas em UTC antes dessa alteração, preservam suas datas. A sequência permanece ativa se a última leitura estiver em hoje, ontem ou numa data ainda futura após mudar de fuso.

O histórico conta cada nova transição de capítulo para concluído. Desmarcar corrige o progresso do plano e preserva o histórico. Marcar novamente após desmarcar registra uma nova leitura. Repetir uma marcação de capítulo já concluído ou reenviar a mesma chave de idempotência mantém a contagem.

### `users/{uid}/bibleNotes/{noteId}`

Notas de estudo e versículos em destaque vinculados a um livro/capítulo bíblico (`GET /v1/bible/notes`, `POST /v1/bible/notes`, `DELETE /v1/bible/notes/{noteId}`). Armazenadas em subcoleção própria para não inflar o documento único `biblePlans/{planId}` e manter o carregamento do plano em **1 único read**.

- `bookCode`: `string` (código canônico ARC, ex.: `"PSA"`, `"ROM"`)
- `chapter`: `number` (`1..150`, validado contra os capítulos do livro)
- `verse`: `string | null` (`1..24` caracteres opcionais, ex.: `"1-2"`)
- `verseText`: `string | null` (`1..600` caracteres opcionais com o trecho destacado)
- `note`: `string` (`1..1000` caracteres com a anotação do leitor)
- `createdAt`, `updatedAt`: `timestamp`

### `familyInvites/{code}` e `users/{uid}/familyInvites/{code}`

Convite privado de uso único para compartilhamento familiar (`POST /v1/family/invites`, `GET /v1/family/invites`, `DELETE /v1/family/invites/{code}`, `GET /v1/family/invites/{code}/preview`, `POST /v1/family/invites/{code}/accept`).

- `code`: `string` (token aleatório URL-safe de 16 caracteres)
- `inviterUid`: `string` (nunca retornado no `preview`)
- `inviterDisplayName`: `string` (nome de exibição resolvido no momento da criação)
- `relationship`: `"spouse" | "child" | "parent" | "sibling" | "grandparent" | "grandchild" | "relative" | "friend" | "other"`
- `relationshipLabel`: `string | null` (até 40 caracteres)
- `visibility`: `{ shareBible, shareBooks, shareMovies, shareSeries, shareReadingActivity }` (`boolean`)
- `note`: `string` (recado opcional, até 160 caracteres)
- `status`: `"pending" | "accepted" | "revoked" | "expired"`
- `createdAt`, `expiresAt`: `timestamp` (validade padrão de 7 dias; limite de 20 convites pendentes por conta)
- `acceptedByUid`, `acceptedAt`: preenchidos atomicamente no aceite.

> **Espelhamento e custo em reads**: a prévia do convite (`GET /v1/family/invites/{code}/preview`) consome **1 read** em `familyInvites/{code}` sem expor `uid` nem `email`. O espelho em `users/{uid}/familyInvites/{code}` permite listar convites enviados sem índice composto na coleção raiz.

### `users/{uid}/familyMembers/{memberUid}`

Vínculo bilateral espelhado criado atomicamente na transação de aceite do convite (`GET /v1/family/members`, `PATCH /v1/family/members/{memberUid}`, `DELETE /v1/family/members/{memberUid}`, `GET /v1/family/members/{memberUid}/overview`, `GET /v1/family/members/{memberUid}/items`).

- `memberUid`, `displayName`: `string`
- `relationship`: grau de parentesco escolhido pelo dono do documento (`users/{uid}`)
- `relationshipLabel`: `string | null` (rótulo personalizado até 40 caracteres)
- `myVisibility`: categorias que `uid` permite que `memberUid` veja
- `theirVisibility`: espelho sincronizado atomicamente com o `myVisibility` do lado oposto
- `connectedAt`, `updatedAt`: `timestamp` (limite de 30 familiares por conta)

> **Privacidade estrita e limpeza automática**:
>
> - A rota `overview` consome **2 reads** (`users/{viewerUid}/familyMembers/{memberUid}` + `users/{memberUid}/stats/summary`) e omite (`null`) qualquer bloco desativado em `theirVisibility`, além de omitir sempre `featuredQuote` e `recentActivity` para evitar vazamento de citações ou livros não compartilhados.
> - A rota `items` reutiliza os índices existentes de `mediaItems`, retorna `403 visibility_restricted` quando a categoria está desabilitada e projeta `SharedMediaItem` sem `notes`, `collectionIds` ou `quotesCount`.
> - Em `DELETE /v1/family/members/{memberUid}`, ambos os lados são removidos na mesma transação. Em `DELETE /v1/me`, os vínculos espelhados em `users/{memberUid}/familyMembers/{uid}` e os convites raiz em `familyInvites/{code}` são limpos em lotes.

### `users/{uid}/idempotencyKeys/{opHash}`

Registros transacionais para deduplicação de retentativas quando o cliente envia o cabeçalho `Idempotency-Key` em operações de escrita (`POST`, `PATCH`, `PUT`, `DELETE`).

- `key`: `string` (chave enviada em `Idempotency-Key`, 1..128 caracteres imprimíveis)
- `operation`: `string` (ex.: `"books.create"`, `"books.update:{id}"`, `"bible.toggle:{planId}"`)
- `requestHash`: `string` (SHA-256 do payload normalizado; reutilizar a mesma chave com payload diferente retorna HTTP `409`)
- `resourceId`: `string` (opcional)
- `responseJson`: `bytes` (opcional; replay da resposta original)
- `createdAt`, `expiresAt`: `timestamp` (TTL padrão de 24 horas para política de limpeza do Firestore)

---

## 2. Índices Compostos e Consultas

Os índices compostos iniciais ficam declarados em `infra/firebase/firestore.indexes.json`:

1. `mediaItems`: `(type ASC, updatedAt DESC)` — listagem por tipo de mídia (`book`, `movie`, `series`).
2. `mediaItems`: `(type ASC, status ASC, updatedAt DESC)` — listagem filtrada por tipo e status.
3. `mediaItems`: `(status ASC, updatedAt DESC)` — visão geral por status.
4. `mediaItems`: `(type ASC, tags CONTAINS, updatedAt DESC)` — filtragem de livros por tag exata.
5. `mediaItems`: `(type ASC, status ASC, tags CONTAINS, updatedAt DESC)` — filtragem de livros por status e tag.
6. `mediaItems`: `(type ASC, searchTokens CONTAINS, updatedAt DESC)` — busca indexada por palavra/prefixo dentro de um tipo.
7. `mediaItems`: `(type ASC, status ASC, searchTokens CONTAINS, updatedAt DESC)` — busca indexada combinada com status dentro de um tipo.
8. `mediaItems`: `(searchTokens CONTAINS, updatedAt DESC)` — busca indexada entre tipos de mídia.
9. `mediaItems`: `(status ASC, searchTokens CONTAINS, updatedAt DESC)` — busca indexada entre tipos filtrada por status.
10. `mediaItems`: `(collectionIds CONTAINS, updatedAt DESC)` — listagem mista de membros de uma estante/coleção ou filtragem de mídias por estante.
11. `mediaItems`: `(status ASC, collectionIds CONTAINS, updatedAt DESC)` — itens de uma estante filtrados por status.
12. `mediaItems`: `(type ASC, collectionIds CONTAINS, updatedAt DESC)` — livros ou tipo específico de mídia filtrados por estante.
13. `mediaItems`: `(type ASC, status ASC, collectionIds CONTAINS, updatedAt DESC)` — tipo específico de mídia filtrado por status e estante.
14. `consumptionLogs`: `(mediaItemId ASC, createdAt DESC)` — histórico de um item específico.
15. `consumptionLogs`: `(loggedDate DESC, createdAt DESC)` — histórico geral paginado por data civil e evolução semanal.
16. `consumptionLogs`: `(mediaItemId ASC, loggedDate DESC, createdAt DESC)` — histórico de um livro por período.
17. `consumptionLogs`: `(kind ASC, loggedDate DESC, createdAt DESC)` — filtro por tipo de evento (`reading`, `reread`, `correction`, `edition_change`).
18. `consumptionLogs`: `(mediaItemId ASC, kind ASC, loggedDate DESC, createdAt DESC)` — filtro combinado por livro e tipo de evento.
19. `bibleNotes`: `(bookCode ASC, createdAt DESC)` — listagem paginada de notas e versículos em destaque de um livro.
20. `bibleNotes`: `(bookCode ASC, chapter ASC, createdAt DESC)` — listagem paginada filtrada por livro e capítulo.
21. `bookQuotes`: `(mediaItemId ASC, createdAt DESC)` — listagem paginada de citações e anotações de um livro.

Todas as listagens usam paginação por cursor opaco versionado (`startAfter` em `(updatedAt DESC, __name__ DESC)`), vinculado ao filtro ativo (`400 invalid_cursor` em divergências), com `limit` padrão de `20` e máximo de `50`. Consultas que exigem pós-filtragem (múltiplos termos em `q`, `tag` + `q` ou busca sem `type`) limitam a varredura por página a no máximo `100` leituras e emitem `nextCursor` para continuar na fatia seguinte sem duplicações ou omissões.

### Posição de retomada de séries

Uma mídia do tipo série pode ter um mapa opcional details.seriesProgress
com os campos season e episode. O contador details.currentEpisode mantém a
semântica de progresso absoluto para clientes e documentos anteriores. Uma
edição feita pelo campo legado limpa a posição anterior por temporada, a menos
que a mesma requisição indique uma posição atualizada.
