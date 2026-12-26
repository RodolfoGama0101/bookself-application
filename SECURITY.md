# Política de Segurança — Bookself

## Versões suportadas

| Componente           | Versão / Branch   | Suporte de segurança |
| :------------------- | :---------------- | :------------------- |
| `apps/api` (Go)      | `main` (Go 1.26+) | Sim                  |
| `apps/web` (Next.js) | `main`            | Sim                  |
| `apps/mobile` (Expo) | `main`            | Sim                  |
| `infra/firebase`     | `main`            | Sim                  |

## Como reportar uma vulnerabilidade

**Não abra issues públicas para vulnerabilidades de segurança.**

1. Utilize o recurso privado **GitHub Security Advisories** deste repositório (_Security_ → _Advisories_ → _Report a vulnerability_).
2. Inclua na descrição:
   - Componente afetado (`apps/api`, `apps/web`, `apps/mobile`, `infra/firebase` ou `packages/*`).
   - Passos claros para reprodução ou prova de conceito mínima.
   - Impacto estimado (ex.: exposição de dados entre contas, bypass de auth, XSS/CSP, DoS).

## Prazo de resposta (SLA de referência)

- **Confirmação de recebimento:** até 72 horas.
- **Triagem e plano de correção:** até 7 dias para problemas críticos/altos.
- **Correção e divulgação coordenada:** assim que o patch for validado e implantado na `main` / produção.

## Escopo de segurança do projeto

- Isolamento estrito por `uid` via Firebase Authentication ID Token validado na API Go.
- Regras do Cloud Firestore bloqueando todo acesso direto pelo SDK cliente (`allow read, write: if false`).
- Privacidade e conformidade LGPD (`GET /v1/me/export`, `DELETE /v1/me`, limpeza de cache local no logout).
- Hardening contínuo via `CodeQL`, `gitleaks`, `trivy`, `golangci-lint`, `govulncheck` e `pnpm audit`.
