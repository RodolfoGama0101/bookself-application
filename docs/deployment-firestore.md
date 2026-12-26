# Deploy de regras e índices do Firestore

Use o ambiente `production` do GitHub Actions e limite a publicação à branch
`main`. Configure as variáveis `GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER`
e `FIRESTORE_DEPLOY_SERVICE_ACCOUNT` nesse ambiente. Use uma conta dedicada de
Workload Identity Federation vinculada apenas ao repositório, à branch e ao
ambiente de produção. Conceda os acessos para publicar regras e administrar
índices. A identidade do deploy é independente da conta de runtime da API.

O workflow **Deploy Firebase Rules & Indexes** roda por disparo manual após
validar as regras no emulador. Antes de publicar, compare os índices versionados
com os ativos no console. Após publicar, aguarde a disponibilidade dos índices
e valide a aplicação com dados sintéticos. A configuração mantém o bloqueio de
leitura e escrita pelo SDK cliente.

Para recuperar regras, reverta o commit responsável por meio de PR na `main`
e dispare o workflow novamente. Revise a recuperação de índices separadamente
e preserve índices ativos enquanto a revisão anterior da API estiver em uso.

## Estratégia de backup e recuperação

No plano **Always Free** do Cloud Firestore, backups gerenciados contínuos
(PITR — Point-in-Time Recovery) e exportações agendadas automáticas exigem
faturamento ativo (plano Blaze) e geram cobrança por armazenamento em Cloud
Storage e operações de leitura.

Enquanto o projeto operar com orçamento zero / Always Free:

- **Portabilidade por usuário (LGPD):** cada titular pode exportar sua própria
  biblioteca em JSON (`GET /v1/me/export`) ou CSV diretamente na tela de Conta.
- **Snapshot manual antes de migrações:** antes de mudanças estruturais de
  esquema ou scripts em lote, execute uma exportação pontual para um bucket GCS
  dedicado na mesma região (`us-central1`):

  ```bash
  gcloud firestore export gs://<BACKUP_BUCKET>/backups/$(date -u +%Y%m%dT%H%M%SZ) \
    --project=<GCP_PROJECT_ID>
  ```

- **Restauração (runbook):** para restaurar um snapshot em ambiente de teste ou
  produção (após validar o impacto em dados novos gravados após o snapshot):

  ```bash
  gcloud firestore import gs://<BACKUP_BUCKET>/backups/<TIMESTAMP> \
    --project=<GCP_PROJECT_ID>
  ```

- **Meta operacional (RPO/RTO):** sem PITR/backup automático, o RPO para
  migrações planejadas é o momento do último export manual pré-deploy e o RTO
  depende do volume de documentos importados (minutos para centenas de usuários).
  Caso o projeto evolua para plano Blaze, habilite backups diários agendados e
  retenção de 7 dias com política de ciclo de vida no bucket GCS.
