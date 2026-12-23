# fe-offline-pwa — guia para agentes e desenvolvedores

Repositório com a biblioteca **Offline Query** (`src/shared/offline`) e uma PWA
de demonstração (cadastro de empresas e usuários) que a consome. Visão geral e
exemplos de uso no [README](./README.md).

Usuários e Vistorias usam o motor de comandos, com a fila do técnico
conectado (login simulado). Empresas continua com a fila v1, e o TanStack
mantém o cache de leitura das três funcionalidades.

Ao trabalhar dentro de `src/shared/offline`, leia também o guia do pacote:
[`src/shared/offline/AGENTS.md`](./src/shared/offline/AGENTS.md).

## Estrutura

| Caminho                                        | Conteúdo                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| `src/shared/offline/`                          | A biblioteca, com testes e documentação próprios                    |
| `src/shared/lib/query-client.ts`               | Configuração da biblioteca nesta aplicação                          |
| `src/modules/Companies/`, `src/modules/Users/` | Funcionalidades que consomem a biblioteca                           |
| `src/modules/Inspections/`                     | Vistorias, o módulo de campo da demonstração                        |
| `src/modules/Technicians/`                     | Login simulado do técnico, dono da fila de comandos                 |
| `src/shared/lib/technician-session.ts`         | Sessão do técnico: liga a entrada e a troca ao `setOwner`           |
| `src/shared/types/tanstack-query.ts`           | `Register` do TanStack: `meta` da biblioteca + campos da aplicação  |
| `server/`                                      | API de demonstração: proxy idempotente à frente do `json-server`    |
| `tests/browser/`                               | Cenários Playwright de comportamento offline real                   |
| `tests/performance/`                           | Teste de carga do snapshot no IndexedDB                             |
| `database.json`                                | Dados do `json-server`; alterado pelo uso local, não commitar à toa |

## Comandos

```bash
pnpm install
pnpm start:api      # API na 3001: proxy idempotente + json-server interno
pnpm start:dev      # Vite na porta 3000
pnpm build && pnpm preview   # necessário para testar Service Worker e boot offline
pnpm test           # unitários
pnpm test:browser   # Playwright (Chromium)
pnpm test:load      # teste de carga
pnpm lint
pnpm typecheck
pnpm format:check
```

## Convenções

- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/),
  validados por commitlint. Linhas do corpo com no máximo 100 caracteres.
  Commits atômicos, sem linha de coautoria de IA.
- **Formatação:** Prettier roda no pre-commit (lint-staged) sobre `.ts`/`.tsx`.
- **TypeScript:** `erasableSyntaxOnly` e `verbatimModuleSyntax` estão ligados.
- **Idioma:** código e TSDoc em inglês; documentação e textos da interface em
  português.
- **Fronteira:** a biblioteca nunca importa da aplicação. Regras de domínio
  (invalidação por entidade, textos, bloqueios) ficam em `src/modules` ou em
  `src/shared/lib`.
- **Branch principal:** `main`. A CI roda lint, typecheck e testes unitários.
