# ADR 0005 — Modelo bilateral de compartilhamento Família

- **Status:** Aceito
- **Data:** 2026-12-25
- **Contexto:** `MEL-40` (`docs/improvements-roadmap.md`)

## Contexto

A funcionalidade **Família** permite que dois usuários autenticados compartilhem seletivamente estante de livros, mídias, progresso bíblico e metas de leitura com consentimento mútuo.

## Decisão

1. Modelar o vínculo de forma **bilateral e explícita** em `users/{uid}/familyMembers/{memberUid}`, com preferências individuais de visibilidade por membro (`FamilyVisibility`).
2. Gerenciar convites com código curto em `familyInvites/{code}` (coleção raiz para lookup direto) e espelho em `users/{uid}/familyInvites/{code}`, impondo expiração e limite de convites pendentes por usuário (`MaxPendingInvitesPerUser = 20`).
3. Validar leituras de biblioteca de familiares exclusivamente na API Go, conferindo vínculo ativo e flags de visibilidade antes de consultar os documentos do membro alvo.
4. Permitir revogação unilateral imediata, removendo os vínculos espelhados em transação.

## Consequências

- **Positivas:** isolamento estrito de dados, controle granular de privacidade e custo previsível de leituras (zero acesso direto pelo SDK cliente).
- **Trade-off:** operações de aceite, revogação e alteração de nome de exibição exigem consistência transacional/sincronização entre documentos espelhados.
