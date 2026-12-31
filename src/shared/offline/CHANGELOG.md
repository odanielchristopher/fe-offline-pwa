# Changelog

Mudanças relevantes do pacote `src/shared/offline`. Formato inspirado em
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/); as versões
seguirão [SemVer](https://semver.org/lang/pt-BR/) quando o pacote for publicado
(Fase 15 do [roadmap](./docs/ROADMAP.md)).

## [Não publicado]

### Adicionado

- Ouvinte por tipo de evento (Fase 7,
  [ADR-0016](./docs/adr/0016-dependencias-e-ids-temporarios.md)):
  `engine.on(type, listener)`, com os campos do evento inferidos. O tipo
  `EngineEventOf` é exportado.
- Dependências entre registros (Fase 7): `dependsOn` em `engine.define` e em
  `offline` do adaptador TanStack. Por faixas, o comando espera as escritas
  anteriores dos registros que cita, e a inspeção mostra `waiting-for-dependency`
  com o comando que o segura. Um comando vencido ou aposentado de que outro
  depende vira falha em vez de ser descartado.
- Editar e compactar recalculam as dependências (Fase 7). `edit` recusa uma espera
  em círculo e, no FIFO global, a dependência de um comando que está atrás na fila.
- ID do servidor (Fase 7): `serverId` em `engine.define` e em `offline` do adaptador
  TanStack lê o ID definitivo da resposta. O motor grava a correspondência com o ID do
  aparelho, por dono, libera os comandos dependentes e emite `serverIdAssigned`.
- Conversão de IDs (Fase 7): `resolveId(entity, id)` no contexto do handler, em cada
  comando de `BatchSyncTransport` e em `engine.resolveId`. Durante o envio, um ID que
  ainda virá de outro comando lança um erro se faltar `dependsOn`, e um ID não convertido
  gera um aviso em desenvolvimento. Um `SyncTransport` próprio precisa repassar
  `resolveId` a `execute`.
- Um registro com dois IDs (Fase 7): um comando escrito com o ID do servidor recebe o
  assunto e a faixa do ID temporário. `commandsOf`, `discardSubject`, `dependsOn`, edição
  e compactação aceitam qualquer um dos dois.
- ID que nunca chega (Fase 7): se o comando que traria o ID do servidor sai da fila sem
  ele, os que precisam do ID viram falha com o tipo `dependency` e o registro em
  `lastError.missing`. `retry` os recusa, e `edit` os aceita se deixarem de citar o
  registro. `CommandDependencyError` é exportado. `FailureKind` ganhou um valor: um
  `Record<FailureKind, …>` da aplicação precisa incluí-lo.
- Dependências no DevTools (Fase 7): o detalhe lista os registros de que o comando
  depende e cita o que ficou sem ID do servidor, e o histórico mostra o ID recebido
  (`tmp-1 → 42`). `InspectionEvent` virou a união de `CommandTransition` e
  `ServerIdTransition`: verifique `action` antes de ler os campos do comando.
- Dependência e ID temporário na demonstração (Fase 7): Vistorias cadastra um local
  sem conexão e abre uma vistoria nele, enviada com o ID que o servidor deu ao local.
- `engine.edit` recupera um comando vencido ou uma falha que passou da validade
  (Fase 7). `retry` continua recusando os dois.
- Assunto do comando (Fase 6,
  [ADR-0015](./docs/adr/0015-assunto-edicao-e-compactacao.md)): `subject` em
  `engine.define` e em `offline` do adaptador TanStack declara a entidade que o
  comando altera. Ele é gravado no comando e dá a faixa quando o tipo não
  declara `lane`. Comandos antigos o recebem quando o tipo é declarado.
- Consulta e descarte por assunto (Fase 6): `engine.commandsOf`,
  `engine.discardSubject`, que informa os comandos que ficaram por estarem em
  envio, e `filterBySubject` para seletores de `useCommands`.
- Edição de comandos (Fase 6): `engine.edit(id, payload)` troca o conteúdo de um
  comando na fila, na mesma posição, e renova a validade. Depois de uma
  tentativa, o comando recebe um ID novo e guarda o anterior em `supersedes`.
  Evento `edited`, com `previousId` quando o ID muda.
- Compactação (Fase 6): `compact` em `engine.define` e em `offline` do adaptador
  TanStack junta escritas repetidas do mesmo assunto antes do envio, com
  `'latest'` ou uma função da aplicação. Evento `compacted`. Todos os `send()` do
  comando recebem o mesmo resultado.
- Assunto, compactação e edição na demonstração (Fase 6): Usuários e Vistorias
  declaram `subject` no lugar de `lane`; Vistorias junta as respostas do mesmo
  item e permite corrigir o local de uma vistoria que nunca foi enviada.
- Assunto, edição e compactação no DevTools (Fase 6): o detalhe mostra o assunto
  do comando, e o histórico registra `compacted` e `edited`, com `previousId`
  quando a edição troca o ID. "Enfileirado em" virou "Gravado em", porque uma
  edição ou compactação renova essa data.
- Teste que fixa a receita mínima
  ([princípio 10](./docs/PRINCIPLES.md#10-simples-por-padrão)).
- Versão do payload e migração por tipo (Fase 5,
  [ADR-0010](./docs/adr/0010-formato-e-ciclo-de-vida-do-registro.md)):
  `version` e `migrate` em `engine.define` e em `offline` do adaptador TanStack.
  O comando gravado ganha `version`, e o motor regrava os comandos antigos ao
  declarar o tipo. Eventos `migrated` e `CommandMigrationError`.
- Tipos renomeados e aposentados (Fase 5): `replaces` na declaração regrava
  comandos de nomes antigos; `retiredTypes` no motor descarta ou falha os
  comandos de tipos removidos na restauração, com o evento `retired` e
  `CommandRetiredError`. `migrated` passa a trazer `fromType`. O descarte só
  remove o último comando da faixa; os demais viram falha
  ([ADR-0011](./docs/adr/0011-descarte-de-tipo-aposentado-respeita-a-faixa.md)).
- Validade (Fase 5): `expiry: { maxAgeMs, action }` no motor e por tipo,
  desligada por padrão. Avaliada na restauração, antes de cada passagem e no
  prazo do próximo vencimento. Novo tipo de falha `expired`, evento `expired`,
  `CommandExpiredError` e `engine.canRetry(id)`. Um comando vencido só pode ser
  descartado ([ADR-0012](./docs/adr/0012-comando-vencido-so-pode-ser-descartado.md)).
- Dono da fila (Fase 5): opção `owner: { onChange, stores? }`, `setOwner`,
  `getOwner` e `clearOwner`. Cada dono tem a sua coleção, e a troca mantém ou
  apaga os dados do dono anterior, sem padrão. Porta `OwnerScopedStore`,
  eventos `ownerChanged` e `ownerCleared`, `CommandOwnerChangedError` e o dono
  em `inspect().owner` e no DevTools. Um resultado que chega depois de o
  comando ser apagado é ignorado.
- Relatório da passagem (Fase 5): `sync()` resolve com um `SyncReport` (início,
  fim e IDs concluídos, com nova tentativa, com falha por tipo e vencidos), e o
  evento `syncCompleted` o entrega em toda passagem.
- Demonstração da [idempotência](./docs/IDEMPOTENCY.md#demonstração) (Fase 5):
  a API da PWA passa por um proxy que aplica a receita, Usuários envia
  `Idempotency-Key` e um cenário Playwright derruba a resposta e confirma que
  o reenvio não duplica o registro.
- Módulo de campo Vistorias na demonstração (Fase 5): login simulado de
  técnico como dono da fila, modal de troca com pendências, reinício do cache
  de leitura na troca e escritas com confirmação local numa faixa por vistoria.
- `waitingForHandler` e a elegibilidade `waiting-for-handler` trazem `reason`
  (`missing-type` ou `newer-version`). Nova elegibilidade breve
  `waiting-for-migration`.

- Roadmap reorganizado a partir da Fase 5: fundamentos do registro primeiro
  (versão, validade, fila por usuário, relatório e idempotência), módulo de
  campo de referência e React Native como fase em aberto.
- [ADR-0009](./docs/adr/0009-toda-escrita-passa-pela-fila.md): toda escrita
  passa pela fila, mesmo online.
- Princípio 10, "Simples por padrão", e a
  [receita de idempotência no servidor](./docs/IDEMPOTENCY.md).

- Fase 4 com API de inspeção, leitura direta de comandos persistidos e DevTools
  com histórico, avisos, reenvio, descarte e pausa de envios. O painel da PWA
  é habilitado em desenvolvimento. A [ADR-0007](./docs/adr/0007-inspecao-do-motor.md)
  registra as decisões.
- Eventos `dispatched` (com `attempt`) e `reopened` no `OfflineEngine`.
- `sync({ target })` envia só um comando, se ele for a cabeça pronta da faixa.
- `SyncSnapshot.canDispatch`: o motor está iniciado, online e sem pausa.
- `EngineInspection.lanes`, um resumo por faixa com cabeça, comandos e estado.
- Porta `SyncPauseSource` (classe abstrata) e `SyncPause` em `offline/devtools`.
- Painel com visão por faixas, trilha com começo e fim, filtro por faixa,
  layouts para tablet e celular, e props `position` e `offset` do gatilho.
  Estilo com Tailwind isolado pelo prefixo `oq:`
  ([ADR-0008](./docs/adr/0008-estilo-do-devtools-com-tailwind-isolado.md)).
- Site de documentação em `docs/site`, com roadmap, mapa de classes e fluxos
  lidos de arquivos JSON.

- Fase 3 com FIFO global por padrão, faixas opcionais, backoff persistido,
  transportes unitário e em lote e classificação configurável de falhas.
- Na demo, Usuários ativa faixas por registro e exibe ações nas falhas
  persistidas. A [ADR-0006](./docs/adr/0006-sincronizacao-por-faixas.md)
  registra as decisões.

- Armazenamento e fila de comandos (Fase 2), com a porta `OfflineStorage`,
  implementações em memória, Web Storage e IndexedDB, e a `CommandQueue`.
- `OfflineEngine` com envio FIFO, estratégias de conectividade, descarte
  que rejeita a promessa do chamador e espera por handlers.
- Adaptador TanStack com confirmação `server` ou `local` e hook React
  `useCommands`. A [ADR-0005](./docs/adr/0005-confirmacao-e-fifo.md) registra
  as decisões de confirmação e ordem.

- Conectividade (Fase 1), primeira parte do núcleo sem dependências: porta
  `ConnectivityMonitor`, adaptadores `NavigatorConnectivity` e
  `HealthCheckConnectivity` e a ponte `TanStackConnectivityBridge`. A API passa
  a contar como online só quando responde.
- Princípios, roadmap, glossário, registro de decisões (ADRs 0001 a 0004) e
  `AGENTS.md` para quem continuar o desenvolvimento (Fase 0).
- Opção `mutations.onSuccess(mutation, client)` em `OfflineQueryClient`, para a
  aplicação definir a política pós-sucesso, como invalidar queries.
- Tipos `OfflineQueryMeta` e `OfflineMutationMeta`, para a aplicação compor o
  `Register` do TanStack Query.

### Alterado

- A [receita de idempotência](./docs/IDEMPOTENCY.md) e a API de demonstração
  guardam só os resultados de sucesso (Fase 6). Uma recusa é avaliada outra vez
  quando o comando é reenviado com a mesma chave. A receita passa a descrever
  como evitar a duplicação ao editar uma criação cuja resposta se perdeu.
- Um seletor de faixa que lança erro num comando já gravado passa a falhar só
  esse comando. Antes, a restauração inteira era rejeitada.
- `attempts` conta o envio, não o resultado (Fase 6,
  [ADR-0015](./docs/adr/0015-assunto-edicao-e-compactacao.md)): o motor grava a
  tentativa antes de chamar o transporte. O comando entregue ao transporte e
  aos eventos `dispatched` e `completed` já traz a tentativa em curso. O limite
  de reenvios não muda.
- **Incompatível:** o gerador de IDs padrão não cai mais para data e contador,
  que não eram únicos entre aparelhos. Sem `crypto.randomUUID`, usa um UUID v4
  de `crypto.getRandomValues`; sem nenhum dos dois, o construtor do motor lança
  um erro pedindo `generateId`.
- O núcleo passa a ser verificado sem os tipos do DOM
  (`tsconfig.offline-core.json` no `pnpm typecheck`), como base para React
  Native.
- **Incompatível:** `QueueSnapshot.sendingId` foi removido. Use
  `sendingIds.includes(id)`; no FIFO global a lista tem no máximo um ID.
- **Incompatível:** `sync.simulation` virou `sync.pause`, `SyncSimulation`
  virou `SyncPause` com `setPaused`, o estado `simulated-offline` virou
  `paused` e `EngineInspection.simulatedOffline` virou `paused`. No inspetor,
  `simulation` virou `pause`, `setOffline` virou `setPaused` e `canSimulate`
  virou `canPause`. O histórico registra `dispatched` no lugar de `sending` e
  ganhou `commandSequence`.
- `SyncEngine` virou um orquestrador de `EligibilityEvaluator`,
  `SyncScheduler`, `TransportDispatcher` e `RetryPolicy`. `OfflineInspector`
  virou uma fachada de `InspectionHistory` e `WarningEvaluator`, e reenviar no
  modo manual envia só o comando reaberto.
- `ListenerSet` reúne o padrão de notificar ouvintes isolando erros, e
  `MAX_TIMER_DELAY` existe num único módulo (`shared/`).
- A regra de fronteira do ESLint cobre `shared/` e `devtools/` (fora
  `devtools/react`) e proíbe o núcleo de importar o DevTools.
- Usuários lê `getSyncSnapshot().canDispatch` em vez da simulação.
- `OfflineEngine` virou uma fachada que monta as peças do motor, sem mudança
  de comportamento nem de API pública. A escrita foi para `CommandWriter`, os
  resultados da passagem para `SyncOutcomes` e os chamadores para
  `PendingCallers`. `engine/lifecycle/` reúne `RecordLifecycle`,
  `CommandUpgrader`, `RetiredTypes`, a migração e a validade; `engine/owner/`
  reúne `OwnerScope` e `OwnerTransitions`; `engine/sync/` reúne a passagem de
  envio. `SerialOperations` (`shared/`) serializa as operações do motor e as
  trocas de dono.
- `CommandQueue` virou uma fachada com a mesma API: `CommandStore` lê e grava
  a coleção, `QueueState` publica o snapshot e funções puras em
  `command-records.ts` montam, corrigem e regravam os registros. As operações
  da fila também passam por `SerialOperations`.
- `SyncEngine` delegou a liquidação de cada resultado a `CommandSettler` e a
  prontidão (gate e `SyncSnapshot`) a `SyncReadiness`. Os tipos públicos da
  sincronização ficam em `engine/sync/sync-types.ts`, com os mesmos nomes.
- `devtools/react/presentation.ts` virou a pasta `presentation/`, com um
  arquivo por assunto (tons, estados, eventos, formatos, textos dos comandos,
  explicação do detalhe, avisos e JSON). Textos e visual do painel não mudam.
- Os componentes maiores do painel foram para `shell/`, `lanes/` e `detail/`,
  com regras puras, controllers e apresentação separados
  ([ADR-0014](./docs/adr/0014-componentes-do-painel-com-controller.md)). `Empty`
  foi para `common/`. A entrada `devtools/react` exporta os mesmos nomes, e o
  visual não muda.
- As abas Fila e Armazenamento foram para `queue/` e `storage/`, com
  controllers e regras puras (filtros por estado e comparação com a fila).
  Os textos do cabeçalho, do histórico e dos avisos foram para
  `presentation/`. O cabeçalho, o histórico e os avisos continuam soltos.
- `TanStackOfflineAdapter` foi avaliado na revisão de arquivos grandes e
  mantido como está: tipos, a regra de chave para tipo e a classe formam o
  contrato de um único adaptador, sem regra repetida nem sem teste. O
  `mutationOptions` fica como ponto de atenção se crescer.

- Criação e edição de Usuários aguardam o servidor pelo motor de comandos.
  A exclusão confirma a gravação local. Empresas conserva a fila v1.
- O cabeçalho reúne as contagens e aciona a sincronização dos dois fluxos.

- O pacote não lê mais `meta.invalidates` nem `meta.entities`; a invalidação
  por entidade passou para a aplicação.

### Corrigido

- `engine.enqueue` e `engine.send` copiam o payload no momento da chamada. Antes,
  uma alteração feita no objeto enquanto a fila era restaurada chegava ao
  comando gravado.
- O DevTools não sugere mais reenviar um comando vencido ou sem o ID de outro registro,
  que o motor recusa. Ele indica a edição pela aplicação ou o descarte.
- Revisão da Fase 5:
  - reenviar uma falha mais velha que a validade a vencia na hora, e com
    `discard` ela sumia sem aviso. Agora `canRetry` é falso e `retry` rejeita
    ([ADR-0013](./docs/adr/0013-falha-fora-da-validade-nao-reenvia.md));
  - em `missingHandler: 'strict'`, um `setOwner` rejeitado deixava os comandos
    do novo dono sem migrar até recarregar. A migração agora roda antes da
    verificação;
  - um `setOwner` que falhava, por exemplo com `onChange` rejeitando, não
    retomava o envio automático;
  - o descarte de comandos aposentados ou vencidos não considerava um comando
    seguinte que ainda espera o seu tipo e, por isso, não tem faixa.

- A invalidação de Usuários volta a exigir apenas `meta.invalidates` na
  mutation. O callback global trata a confirmação no servidor e o adaptador
  trata as conclusões em segundo plano.

- Um ouvinte de conectividade que lançava erro interrompia os demais e, no
  `HealthCheckConnectivity`, parava o ciclo de verificações. O erro agora é
  isolado e relançado de forma assíncrona (`reportListenerError`).
- A estratégia `custom` persistia queries que não estavam em `success`.

## [1.0.0] — v1 do source package

- `OfflineQueryClient` com estratégias `all`, `explicit` e `custom` para
  queries e mutations, sincronização automática ou manual e descarte seguro.
- `OfflineMutationRegistry` para restaurar `mutationFn` após o reload.
- Porta `OfflinePersister` e adaptador `IndexedDbPersister` com snapshot único,
  throttle e `flush()`.
- Hooks `useOfflineStatus`, `useQueuedMutations` e `useIsMutationQueued`.
