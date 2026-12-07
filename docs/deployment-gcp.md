# Guia de Deploy Free Tier — Google Cloud, Firebase, Vercel e Expo

Este guia detalha como provisionar e publicar todo o monorepo **Bookself** operando dentro das cotas gratuitas.

---

## 1. Pré-requisitos Locais (Windows)

```powershell
# Habilitar pnpm via Corepack
corepack enable

# Instalar Go 1.24+ e Google Cloud CLI
winget install GoLang.Go
winget install Google.CloudSDK
```

---

## 2. Provisionar Projeto Google Cloud + Firebase (Always Free)

1. Crie um projeto no [Firebase Console](https://console.firebase.google.com/) (ou reutilize um projeto GCP existente).
2. Ative:
   - **Authentication** (Provedores: Email/Senha e Google).
   - **Cloud Firestore** (Native Mode, preferência por região Tier 1 como `nam5` / `us-central1` para manter compatibilidade com cotas Always Free).
3. Execute o script de infraestrutura:

```powershell
gcloud auth login
.\infra\scripts\setup-gcp.ps1 -ProjectId "seu-projeto-gcp"
```

---

## 3. Adaptadores Firebase da API

A API Go já integra Firebase Authentication e Firestore via SDKs oficiais.
O ambiente local usa os emuladores. A publicação usa as credenciais da conta
de runtime fornecidas pelo Cloud Run e modos firebase e firestore.

---

## 4. Variáveis e Secrets no GitHub Actions

Os workflows ficam em `.github/workflows/deploy-api.yml` e `.github/workflows/deploy-firebase.yml`.

- **GitHub Repository Variables**:
  - `GCP_PROJECT_ID`: ID do projeto GCP/Firebase.
- **GitHub Repository Secrets**:
  - `GCP_WORKLOAD_IDENTITY_PROVIDER`: recurso completo do Workload Identity Pool/Provider.
  - `GCP_SERVICE_ACCOUNT`: e-mail da Service Account autorizada a fazer push no Artifact Registry e deploy no Cloud Run.
  - `FIREBASE_SERVICE_ACCOUNT`: credencial para deploy das regras e índices de `infra/firebase/`.

> **Dica Always Free**: O workflow de Cloud Run limita `--min-instances=0`, `--max-instances=2`, `--memory=256Mi` e `--cpu=1` na região `us-central1`. Lembre-se de definir uma política de limpeza no Artifact Registry mantendo apenas as 2–3 últimas imagens para ficar abaixo de 0,5 GB/mês.

---

## 5. Deploy Gratuito de Web e Mobile

- **Mobile (`apps/mobile`)**: Use **Expo EAS Build** (Free Tier) com `EXPO_PUBLIC_API_URL` apontando para o Cloud Run e `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=false`.

## Publicação integrada da Web e da API

O projeto Web usa a exportação estática do Next.js para o Firebase Hosting.
O ambiente `production` do GitHub Actions deve aceitar publicações da
`main` e ter um revisor antes da execução do workflow **Deploy API and Web**.
PRs usam build e testes com o emulador. As configurações de produção são
carregadas apenas na publicação.

Configure estas variáveis de ambiente no GitHub:

| Variável                           | Valor esperado                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GCP_PROJECT_ID`                   | Projeto do Firebase Auth, Firestore, Hosting e Cloud Run                                                         |
| `GCP_WORKLOAD_IDENTITY_PROVIDER`   | Nome completo do provedor federado                                                                               |
| `APP_DEPLOY_SERVICE_ACCOUNT`       | Identidade dedicada com acesso a Artifact Registry, Cloud Run e Hosting e permissão para usar a conta de runtime |
| `NEXT_PUBLIC_API_URL`              | Origem HTTPS retornada por Cloud Run para `bookself-api`                                                         |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Domínio de Auth do app Web do mesmo projeto                                                                      |
| `NEXT_PUBLIC_FIREBASE_API_KEY`     | Chave pública do Firebase do app Web                                                                             |
| `PRODUCTION_WEB_ORIGIN`            | Origem HTTPS oficial do Hosting                                                                                  |
| `CORS_ALLOWED_ORIGINS`             | Origens Web HTTPS explícitas, separadas por vírgula                                                              |

O build usa `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false`. Confirme no Firebase
Auth os domínios autorizados e no Cloud Run a conta de runtime e a configuração
efetiva, incluindo a ausência de endereços de emuladores. Publique previamente
as regras e os índices requeridos e aguarde a disponibilidade dos índices.

Dispare o workflow na `main` e registre a revisão da API que recebia tráfego
e a versão publicada no Hosting antes da alteração. Após o preflight CORS,
abra o domínio oficial, cadastre uma conta sintética, leia a estante, faça
uma gravação autenticada e remova os dados e a conta de teste. Em caso de falha,
compare a origem exata no navegador, confirme o projeto do token Firebase e
verifique os logs da revisão do Cloud Run. Para rollback, volte o tráfego à
revisão registrada e selecione a versão anterior no histórico do Hosting.
