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
