# @bookself/web

Aplicação Web do Bookself construída com **Next.js 15 (App Router)**, **Tailwind CSS**, **shadcn/ui** e o design system **Editorial Cobalt**.

## Arquitetura e Fluxos

- **Autenticação obrigatória na entrada (`/login`)**: login com e-mail/senha e Google via Firebase Auth (com fallback explícito para `AUTH_MODE=dev` apenas em desenvolvimento local), redirecionando visitantes não autenticados via `WebAuthGate`.
- **Domínios integrados à API Go (`@bookself/api-client`)**:
  - **Início (`/`)**: painel editorial com sequência diária, leitura bíblica do dia, citação em destaque e atividade recente via `GET /v1/dashboard/summary`.
  - **Bíblia (`/bible`)**: planos guiados (sequencial, cronológico e livre), grade de 1.189 capítulos, notas e versículos em destaque, e atividade mensal.
  - **Livros (`/books`)**: estante paginada, incremento rápido de páginas, Citações & Notas, busca no Google Books / ISBN e importação CSV.
  - **Mídias (`/media`)**: catálogo pessoal e busca/descoberta ao vivo para filmes, séries (`+1 ep`) e músicas.
  - **Coleções (`/collections` e `/vitrine`)**: estantes mistas com mosaico 2×2 de capas e vitrine pública compartilhável.
  - **Leitura & Metas (`/reading`)**: cronômetro de foco ao vivo, heatmap de constância, marcos e metas periódicas.
  - **Conta (`/account`)**: Modo Leitura Confortável, seletor visual de tema, lembretes, exportação JSON e exclusão permanente da conta.
