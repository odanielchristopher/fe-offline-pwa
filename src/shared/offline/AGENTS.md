# Pacote offline — guia para agentes e desenvolvedores

Contexto para quem vai alterar `src/shared/offline`, seja uma pessoa ou um
agente de IA. Leia antes de mudar qualquer arquivo deste diretório.

## O que é

Infraestrutura reutilizável para aplicações React com TanStack Query v5
funcionarem sem conexão. A v1 persiste queries e mutations pausadas. A Fase 2
entrega o motor sem dependências, com armazenamento trocável e fila de comandos.
Usuários e Vistorias usam o motor. Empresas segue na v1. Antes de propor algo novo, leia:

1. [`docs/PRINCIPLES.md`](./docs/PRINCIPLES.md): o que o pacote quer ser e como
   julgar uma decisão;
2. [`docs/ROADMAP.md`](./docs/ROADMAP.md): fases, status e perguntas em aberto;
3. [`docs/adr/`](./docs/adr/README.md): decisões tomadas;
4. [`docs/GLOSSARY.md`](./docs/GLOSSARY.md): o vocabulário usado.

Código novo segue a [ADR-0001](./docs/adr/0001-fila-propria-de-comandos.md) e a
[ADR-0003](./docs/adr/0003-nucleo-sem-dependencias.md).

## Regras para código novo

- **Núcleo sem dependências:** nada de TanStack, React ou bibliotecas de
  terceiros no núcleo; APIs do navegador só dentro de adaptadores.
- **Integrações como adaptadores:** dependem do núcleo, nunca o contrário.
- **Declarar é registrar:** nenhuma API nova pode exigir que o desenvolvedor
  declare a mesma coisa em dois lugares.
- **Transparência:** não sobrescrever métodos de bibliotecas, não interceptar o
  cliente HTTP, não responder no lugar do servidor; toda transição de estado é
  observável.
- **Comandos semânticos:** a fila guarda tipo estável + payload, nunca
  requisições HTTP.
- **Fronteira verificada:** o ESLint (`eslint.config.js`) proíbe imports de
  bibliotecas, da aplicação e de `integrations/` nas pastas do núcleo. Ao criar
  uma pasta de núcleo nova, inclua-a na lista `files` dessa regra.
- **Núcleo sem DOM:** `tsconfig.offline-core.json`, parte do `pnpm typecheck`,
  compila o núcleo só com a biblioteca do ES e os globais de
  `shared/platform-globals.d.ts` (timers, `queueMicrotask`, `console.warn` e
  `crypto`). Um global novo ali é uma dependência nova do núcleo. Ao criar um
  arquivo de núcleo fora das pastas listadas, inclua-o nesse `tsconfig`.
- **Sem regras de domínio:** casos especiais de uma aplicação entram como
  estratégia ou handler da aplicação, não no mecanismo genérico.

## Mapa do código

| Arquivo                                 | Responsabilidade                                                       |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `index.ts`                              | Entrada pública do motor, armazenamento e adaptadores                  |
| `devtools/index.ts`                     | Entrada optativa: `OfflineInspector`, `SyncPause`, histórico e avisos  |
| `devtools/offline-inspector.ts`         | Fachada do inspetor sobre o motor, o histórico e os avisos             |
| `devtools/inspection-history.ts`        | Histórico limitado, alimentado pelos eventos emitidos                  |
| `devtools/warning-evaluator.ts`         | Avisos derivados da inspeção, sem regras de envio próprias             |
| `devtools/react/`                       | Painel React com Tailwind isolado (`oq:`), ver ADR-0008                |
| `devtools/react/presentation/`          | Tons, estados, eventos, formatos e textos do painel, um por arquivo    |
| `devtools/react/shell/`                 | Casca: gatilho, abas, relógio e o controller da seleção                |
| `devtools/react/lanes/`                 | Faixas: regras puras, controller, lista e cartão com a trilha          |
| `devtools/react/detail/`                | Detalhe do comando: campos, payload, ações e seus controllers          |
| `devtools/react/queue/`                 | Aba Fila: alternância, lista de comandos, filtros e controllers        |
| `devtools/react/storage/`               | Aba Armazenamento: leitura, comparação com a fila e tabela             |
| `devtools/react/common/`                | Peças usadas por mais de uma visão, como `Empty`                       |
| `shared/`                               | **Núcleo:** `ListenerSet`, `SerialOperations`, timers, UUID e globais  |
| `connectivity/`                         | **Núcleo:** `ConnectivityMonitor` e adaptadores de plataforma          |
| `storage/`                              | Porta de registros JSON e adaptadores Memory, Web Storage e IndexedDB  |
| `commands/command-queue.ts`             | Fachada da fila: grava pelo store e só então publica o estado          |
| `commands/queue-state.ts`               | Snapshot imutável, envios em curso, espera por handler e ouvintes      |
| `commands/command-store.ts`             | Leitura e gravação de uma coleção do `OfflineStorage`                  |
| `commands/command-records.ts`           | Funções puras que montam, corrigem e regravam o registro               |
| `commands/command-subject.ts`           | Funções puras: assunto e faixa de um comando, e filtro por assunto     |
| `commands/command-dependencies.ts`      | Funções puras: de que registros um comando depende e quem o segura     |
| `commands/wait-cycle.ts`                | Função pura: diz se um comando acabaria esperando por si mesmo         |
| `engine/offline-engine.ts`              | Fachada: monta as peças e expõe a API pública do motor                 |
| `engine/command-selectors.ts`           | Lê assunto, faixa e dependências declarados, com um só ID por registro |
| `engine/command-writer.ts`              | `enqueue` e `send`: grava o comando e dispara o sync                   |
| `engine/command-editor.ts`              | `edit`: troca o conteúdo de um comando que ainda está na fila          |
| `engine/command-compactor.ts`           | `compact`: junta uma escrita nova a um comando que espera o envio      |
| `engine/pending-callers.ts`             | Quem chamou `send()` e espera o resultado, por ID                      |
| `engine/errors.ts`                      | Erros entregues aos chamadores ou gravados no comando                  |
| `engine/identity/server-ids.ts`         | Tabela, por dono, do ID do aparelho para o do servidor                 |
| `engine/identity/server-id-assigner.ts` | Lê o ID da resposta de um comando e o grava                            |
| `engine/identity/id-resolver.ts`        | Converte IDs no envio e nas telas, com erro e aviso                    |
| `engine/identity/missing-server-ids.ts` | Marca como falha quem precisa de um ID que não vai chegar              |
| `engine/identity/subject-aligner.ts`    | Junta na faixa do ID temporário o que foi gravado com o do servidor    |
| `engine/lifecycle/`                     | Preparo, migração, tipos aposentados e validade do registro            |
| `engine/lifecycle/record-lifecycle.ts`  | Prepara os comandos carregados e recusa reenvios                       |
| `engine/lifecycle/command-upgrader.ts`  | Leva o comando gravado ao nome, versão e faixa declarados              |
| `engine/lifecycle/expiry-evaluator.ts`  | Decide quais comandos venceram e se saem ou falham                     |
| `engine/lifecycle/dependent-tracker.ts` | Diz se um comando que vence ainda faz falta a outro da fila            |
| `engine/owner/`                         | Dono atual, coleção por dono, troca e limpeza                          |
| `engine/sync/`                          | Uma passagem de envio e as peças que ela usa                           |
| `engine/sync/sync-engine.ts`            | Orquestra uma passagem: selecionar, despachar, liquidar                |
| `engine/sync/sync-outcomes.ts`          | Resultados da passagem viram chamadores liquidados e eventos           |
| `engine/sync/sync-types.ts`             | Opções, snapshot e callbacks públicos da sincronização                 |
| `engine/sync/sync-readiness.ts`         | Gate de envio e snapshot de prontidão, publicado só quando muda        |
| `engine/sync/command-settler.ts`        | Aplica o resultado: remove, agenda reenvio ou guarda a falha           |
| `engine/sync/eligibility-evaluator.ts`  | Elegibilidade de cada comando, para envio e para inspeção              |
| `engine/sync/sync-scheduler.ts`         | Gatilhos: fila, conexão, pausa, intervalo e fim do backoff             |
| `engine/sync/transport-dispatcher.ts`   | Chama o transporte e exige um resultado por ID                         |
| `engine/sync/retry-policy.ts`           | Classifica erros e decide entre backoff e falha terminal               |
| `integrations/tanstack-query/`          | Ponte com o `onlineManager` e adaptador de mutations por comando       |
| `integrations/react/`                   | Hook `useCommands`                                                     |
| `core/offline-query-client.ts`          | Fachada: `QueryClient`, políticas, sync, descarte e `onSuccess`        |
| `core/offline-mutation-registry.ts`     | Liga `mutationKey` à `mutationFn` antes da restauração                 |
| `ports/offline-persister.ts`            | Porta de persistência (estende o `Persister` do TanStack + `flush`)    |
| `adapters/indexed-db-persister.ts`      | Adaptador IndexedDB: snapshot único, throttle, fila de transações      |
| `react/use-offline-status.ts`           | Hook headless de conectividade, restauração e contagem da fila         |
| `react/use-queued-mutations.ts`         | Seletores reativos de mutations na fila                                |
| `types.ts`                              | Tipos públicos, incluindo `OfflineQueryMeta` e `OfflineMutationMeta`   |
| `tests/`                                | Testes unitários, espelhando `adapters`, `core` e `react`              |

## Invariantes

Regras que o código atual garante e que uma mudança não pode quebrar sem uma
ADR:

- **Sem dependência do host.** Nada aqui importa de `@modules/*` nem de outro
  `@shared/*`. O pacote só conhece `react`, `@tanstack/*` e as APIs do
  navegador.
- **Só `meta.offline` na política v1.** O pacote lê apenas `meta.offline` de queries e
  mutations. Qualquer outro campo de `meta` é da aplicação.
- **Somente `success` é persistido.** Nenhuma estratégia persiste query em outro
  estado.
- **Registro antes da restauração.** Mutations offline só retomam após o reload
  se a função estiver no registry quando o cache for hidratado.
- **Descarte durável na v1.** `discardQueuedMutations()` só resolve depois que o
  snapshot sem a mutation foi gravado (`flush`).
- **Sync e descarte na v1.** Os dois passam pela mesma fila interna e
  nunca disputam a mesma mutation.
- **Fila de comandos.** Grava antes de confirmar, relê antes de enviar e
  respeita a ordem FIFO. Envio em curso e espera por handler são estados
  derivados, observáveis por snapshot ou eventos.
- **Uma regra de elegibilidade.** Envio e inspeção usam o mesmo
  `EligibilityEvaluator`. O DevTools não recalcula regras nem deduz
  transições; o motor as emite.
- **Headless.** O pacote não decide textos, estilos, confirmações nem rollback
  da aplicação. A exceção é o painel optativo em `devtools/react`, que tem
  visual próprio e isolado (ADR-0008) e só entra em desenvolvimento.

## Convenções

- Classes com uma responsabilidade cada, dependências pelo construtor, portas
  como classes abstratas e hooks como adaptadores finos (ver
  [ADR-0002](./docs/adr/0002-componentes-em-classes.md)).
- No painel React, regras puras ficam em `.ts`, o estado num hook
  `use<Componente>Controller` chamado pelo próprio componente, e o JSX no
  componente; pastas por área (ver
  [ADR-0014](./docs/adr/0014-componentes-do-painel-com-controller.md)).
- Só abstraia ou reorganize onde houver evidência: responsabilidades
  misturadas, estado junto do JSX, regra repetida ou sem teste. Nada de pasta,
  arquivo ou hook só por simetria; componentes pequenos e sem estado ficam
  soltos (como `history-view.tsx` e `warning-list.tsx`).
- O projeto compila com `erasableSyntaxOnly`: sem _parameter properties_, sem
  `enum` e sem `namespace`. Use objetos `as const` e `import type`.
- Código, nomes e TSDoc em inglês; documentação em `docs/` em português.
- Toda API pública tem TSDoc com `@remarks` quando há uma regra não óbvia.
- `import.meta.env.DEV` aparece em um único ponto
  (`core/offline-query-client.ts`) e deve ser removido antes do empacotamento;
  não acrescente novos usos.

## Como fazer uma mudança

1. Localize a fase no [roadmap](./docs/ROADMAP.md). Se a mudança não pertence a
   nenhuma, discuta antes de implementar.
2. Se houver escolha de arquitetura, escreva a ADR primeiro.
3. Implemente com testes em `tests/`, no mesmo formato dos existentes.
4. Exporte o que for público por `index.ts` ou pela entrada `index.ts` correspondente em `devtools/`, conforme a ADR-0007.
5. Atualize `docs/API.md`, `docs/ARCHITECTURE.md`, `docs/LIMITATIONS.md`, o
   status no roadmap e o [`CHANGELOG.md`](./CHANGELOG.md).
6. Rode as verificações abaixo antes de considerar a mudança pronta.

## Verificação

Na raiz do repositório:

```bash
pnpm test           # unitários (Vitest + fake-indexeddb)
pnpm typecheck
pnpm lint
pnpm test:browser   # Playwright no Chromium; sobe API e preview sozinho
pnpm test:browser:dev # Playwright para DevTools com Vite
pnpm test:load      # custo do snapshot no IndexedDB real
```

Na primeira execução do Playwright em uma máquina, pode ser preciso instalar o
navegador com `pnpm exec playwright install chromium`.

## Documentação relacionada

- [README do pacote](./README.md): uso e configuração mínima;
- [API pública](./docs/API.md);
- [Arquitetura e fluxos](./docs/ARCHITECTURE.md);
- [Estados do comando](./docs/COMMAND_STATES.md);
- [Limitações](./docs/LIMITATIONS.md);
- [Idempotência no servidor](./docs/IDEMPOTENCY.md);
- [Estratégia de testes](./docs/TESTING.md).
