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

## 3. Plugar SDK Oficial Firebase/Firestore na API Go

Atualmente `apps/api` utiliza apenas a stdlib do Go (com backend `memory` ou `file`). Assim que o **Go 1.24+** estiver instalado no `PATH`:

```powershell
cd apps/api
go get firebase.google.com/go/v4 cloud.google.com/go/firestore
go mod tidy
go test -race ./...
```

Depois, implemente os adaptadores Firestore para `bible.Repository`, `books.Repository`, `collections.Repository` e o `FirebaseTokenVerifier` usando `firebase.google.com/go/v4/auth` seguindo a modelagem de [data-model.md](./data-model.md).

---

## 4. Variáveis e Secrets no GitHub Actions

Os workflows ficam em `.github/workflows/deploy-api.yml` e `.github/workflows/deploy-firebase.yml`.

- **GitHub Repository Variables**:
  - `GCP_PROJECT_ID`: ID do projeto GCP/Firebase.
- **GitHub Repository Secrets**:
  - `GCP_WORKLOAD_IDENTITY_PROVIDER`: recurso completo do Workload Identity Pool/Provider.
  - `GCP_SERVICE_ACCOUNT`: e-mail da Service Account autorizada a fazer push no Artifact Registry e deploy no Cloud Run.

> **Dica Always Free**: O workflow de Cloud Run limita `--min-instances=0`, `--max-instances=2`, `--memory=256Mi` e `--cpu=1` na região `us-central1`. Lembre-se de definir uma política de limpeza no Artifact Registry mantendo apenas as 2–3 últimas imagens para ficar abaixo de 0,5 GB/mês.

---

## 5. Deploy Gratuito de Web e Mobile

- **Web (`apps/web`)**: Importe o repositório na **Vercel** (Hobby / Free Tier) apontando Root Directory para `apps/web` (ou configure build command na raiz com `pnpm --filter @bookself/web build`) e defina `NEXT_PUBLIC_API_URL` com a URL HTTPS do Cloud Run + `NEXT_PUBLIC_FIREBASE_*` com `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false`.
- **Mobile (`apps/mobile`)**: Use **Expo EAS Build** (Free Tier) com `EXPO_PUBLIC_API_URL` apontando para o Cloud Run e `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=false`.

## Deploy de regras e índices do Firestore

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
