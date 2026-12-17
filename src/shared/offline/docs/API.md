# API pública

O contrato público é definido por `src/shared/offline/index.ts`. Assinaturas
detalhadas, parâmetros, retornos, exemplos e observações também estão
disponíveis via IntelliSense nos comentários TSDoc do código.

## Armazenamento e fila de comandos

| API                                  | Responsabilidade                                                                                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OfflineStorage`                     | Porta assíncrona com `get<T>(collection, key)`, `set(collection, key, value)`, `delete(collection, key)`, `list<T>(collection)` e `durability`. Uma gravação substitui um registro JSON. |
| `MemoryStorage`                      | Guarda cópias JSON em memória durante a vida da instância. Durabilidade `memory`.                                                                                                        |
| `WebStorage({ storage, namespace })` | Guarda JSON em `namespace:coleção:chave`. O nome da coleção deve ficar livre de `:`. Usa `session` com `sessionStorage` e `persistent` com `localStorage`.                               |
| `IndexedDbStorage({ databaseName })` | Guarda JSON em `records` com chaves compostas. Serializa operações e confirma escritas após o commit. Durabilidade `persistent`. Use um banco separado do snapshot da v1.                |

`get()` devolve `undefined` quando o registro não existe. `list()` devolve os
registros da coleção sem garantir a ordem. O armazenamento devolve cópias
dos valores e declara a durabilidade para os consumidores.

### `CommandQueue`

Construída com `new CommandQueue(storage, { collection?, generateId })`.
A coleção padrão é `commands`. Cada comando tem `id`, `type`, `payload`,
`status`, `attempts`, `createdAt`, `sequence` e os campos opcionais
`lane`, `lastError`, `retryAttempts` e `nextAttemptAt`.

- `restore()` lê os registros, ordena pela sequência e prepara a próxima.
- `enqueue(type, payload)` grava e devolve um comando pendente.
- `list()` e `get(id)` leem a fila em memória. Trate os dados como somente leitura.
- `update(id, patch)` grava status, detalhes da falha e prazo de reenvio.
- `remove(id)` apaga um comando depois do commit.
- `setSending(id | null)` sinaliza o envio em curso em memória.
- `subscribe(listener)` observa eventos e devolve uma função de cancelamento.
- `getSnapshot()` devolve `commands`, `sendingIds`, o primeiro `sendingId` e `waitingForHandler`.
  A referência muda quando a fila publica uma alteração.

Consulte a [máquina de estados](./COMMAND_STATES.md) para acompanhar o ciclo
de vida de um comando.

### `OfflineEngine`

Configure armazenamento e monitor de conectividade no construtor. O gerador
de ID usa `crypto.randomUUID()` quando disponível e aceita `generateId`.

- `define({ type, execute, lane? })` registra uma definição por tipo.
  `execute(payload, { commandId })` recebe a identidade persistida.
  `lane(payload, { commandId })` seleciona a faixa como texto.
- `restore()` restaura o armazenamento. O padrão `missingHandler: 'wait'`
  aguarda definições futuras. Em `strict`, a restauração rejeita se faltar
  um handler. Uma definição tardia pode preencher a faixa de um registro
  antigo ou criado antes de esse handler ser conhecido.
- `enqueue(type, payload)` confirma ao gravar. `send<R>(type, payload)`
  grava primeiro e aguarda o resultado remoto.
- `sync()` envia comandos elegíveis e compartilha a Promise entre chamadas
  simultâneas. A passagem termina quando não houver trabalho pronto.
- `retry(id)` reabre um comando com falha e reinicia o orçamento de retry.
  Conserva o ID e o contador total de tentativas. Em modo manual, chame
  `sync()` para enviar.
- `discard(id)` remove um comando fora de envio e, após o commit, rejeita
  quem aguarda com `CommandDiscardedError`.
- `getSyncSnapshot()` expõe `isSyncing`, `readyCount` e `nextAttemptAt`.
  `subscribeSync(listener)` avisa sobre mudanças desse snapshot.
- `subscribe(listener)` observa `completed`, `networkError`,
  `retryScheduled`, `failed`, `discarded`, `waitingForHandler`,
  `handlerAvailable` e `syncError`. Em `completed`, `awaited` informa
  se alguém aguardava a resposta nessa sessão.
- `dispose()` cancela os timers e inscrições. Um envio que já iniciou ainda
  pode registrar seu resultado.

#### Seleção, falhas e transporte

- `sync.order` aceita `fifo` (padrão) e `lanes`. Em `lanes`, o motor
  considera a cabeça de cada faixa em ordem de criação. A faixa padrão
  agrupa registros sem seletor ou que aguardam uma definição.
- `sync.mode` aceita `automatic` (padrão) e `manual`. O automático reage
  ao boot, enfileiramento, reconexão, registro de handler e vencimento de
  prazos. `sync.reconnect: false` desativa o gatilho de reconexão e
  `sync.intervalMs` acrescenta um gatilho periódico no automático.
  No manual, um comando online recém-adicionado a uma fila vazia pode
  iniciar imediatamente. As demais passagens partem de `sync()`.
- `classifyError(error, command)` devolve `network`, `transient`,
  `validation`, `conflict` ou `permanent`. Na ausência de uma política,
  o monitor e `isNetworkError(error)` identificam falhas de rede.
  `onTerminalFailure({ command, error, kind, awaited })` devolve `retain`
  (padrão) ou `remove`. Nas duas opções o chamador recebe o erro.
- `sync.retry` aceita `maxAttempts` (5), `initialDelayMs` (1.000) e
  `maxDelayMs` (30.000). O backoff exponencial e seu contador sobrevivem
  ao reload. O modo manual também respeita o prazo.
- `sync.transport` usa `SingleCommandTransport` por padrão.
  `new BatchSyncTransport(submit, limit = 10)` entrega ao consumidor
  até uma cabeça por faixa. `submit(commands)` devolve um resultado por ID
  com `status: 'success', result` ou `status: 'error', error`. Resultados
  ausentes, repetidos ou inesperados fazem o lote entrar em backoff.
  O consumidor pode enviar `command.id` como chave de idempotência quando
  a API a aceitar.

### `TanStackOfflineAdapter`

`new TanStackOfflineAdapter(engine, { queryClient, confirmation?, onBackgroundSuccess? })`.

Chame `adapter.mutationOptions({ mutationKey, mutationFn, offline?, ...options })`
uma vez ao declarar a operação e passe o retorno para `useMutation`.
O tipo do comando usa os segmentos da chave unidos por pontos. Use
`offline.type` para chaves com objetos, arrays ou colisões de nome. O registro
usa a função declarada, com o `queryClient`, o `meta`, a chave e
`commandId` no contexto. `offline.lane` registra o seletor de faixa.

A opção `offline.confirmation` substitui o padrão da instância. Em `'server'`,
a mutation aguarda o resultado da API. Em `'local'`, resolve com
`Command<TVariables>` após a gravação. Em ambos os casos a mutation usa
`networkMode: 'always'` e `retry: false`, e o adaptador limpa `scope`.

`onBackgroundSuccess(definition, result, queryClient)` recebe a confirmação
do servidor para escritas locais ou restauradas sem chamador aguardando.
Para uma escrita com confirmação `'server'` aguardada na sessão atual, use
o `onSuccess` normal do TanStack. Em `'local'`, esse `onSuccess` recebe o
comando gravado. Use `dispose()` para soltar a assinatura de conclusões.

Se usar o `onSuccess` global do `MutationCache` para invalidar queries,
`adapter.isLocalConfirmation(mutation.options.mutationFn)` identifica o
sucesso local. Nesse caso, a invalidação aguarda `onBackgroundSuccess`.
A demonstração declara só `meta.invalidates` nas mutations e usa a mesma
política de invalidação nos dois callbacks globais.

### `useCommands(engine, select?)`

Assina o snapshot da fila com `useSyncExternalStore`. Sem seletor, devolve o
snapshot. Com seletor, devolve o valor calculado a partir dele.

## Classes da v1

### `OfflineQueryClient`

Coordena o `QueryClient`, políticas, persistência e sincronização.

#### Propriedades

- `queryClient`: instância TanStack configurada pelo pacote.
- `persistOptions`: configuração que deve ser passada ao
  `PersistQueryClientProvider`.
- `syncMode`: modo `automatic` ou `manual`.

#### Métodos

- `onRestoreSuccess(): Promise<void>`: finaliza o boot após hidratação.
- `sync(): Promise<void>`: retoma mutations pausadas explicitamente.
- `isMutationOfflineEnabled(mutation): boolean`: calcula a política efetiva.
- `discardQueuedMutations(filters): Promise<DiscardQueuedMutationsResult>`:
  descarta mutations seguras e força persistência.

### `OfflineMutationRegistry`

Mantém a relação entre `mutationKey` e `mutationFn`.

- `register(options): this`: registra uma definição canônica.
- `has(mutationKey): boolean`: verifica se a chave está registrada.
- `registerDefaults(queryClient): void`: instala as funções no cliente.

Registrar a mesma chave novamente substitui a função anterior.

### `OfflinePersister`

Porta abstrata compatível com o `Persister` do TanStack e acrescida de
`flush()`.

- `persistClient(client): Promise<void>`;
- `flush(): Promise<void>`;
- `restoreClient(): Promise<PersistedClient | undefined>`;
- `removeClient(): Promise<void>`.

Adapters alternativos precisam respeitar ordem das gravações e semântica de
durabilidade do `flush()`.

### `IndexedDbPersister`

Adapter padrão que persiste o snapshot completo em um único registro.

```ts
new IndexedDbPersister({
  databaseName: 'customer-portal',
  databaseVersion: 1,
  storeName: 'tanstack-query',
  key: 'offline-cache',
  throttleTime: 1_000,
});
```

Gravações dentro da janela de throttle compartilham uma Promise e armazenam
somente o snapshot mais recente.

## Conectividade

Primeira parte do núcleo sem dependências ([ADR-0003](./adr/0003-nucleo-sem-dependencias.md)).
Os monitores são independentes do TanStack Query e de React.

### `ConnectivityMonitor`

Porta (classe abstrata) com o estado `'online' | 'offline'`.

- `getStatus()` e `isOnline()`: último estado observado;
- `subscribe(listener)`: recebe cada mudança e devolve a função de cancelamento;
  um ouvinte que lançar erro não interrompe os demais nem quem mudou o estado
  (o erro é relançado de forma assíncrona, nunca engolido);
- `isActive()`: se há inscritos.

O ciclo de vida é o mesmo para todo monitor: o primeiro inscrito ativa a
observação (eventos, consultas periódicas) e o último cancelamento a encerra.
Sem inscritos, nenhum trabalho roda em segundo plano. Um adaptador novo estende a
classe e implementa `activate()` e `deactivate()`, chamando `setStatus()`.
Para registrar os erros de ouvintes em outro lugar, sobrescreva
`reportListenerError(error)`.

### `NavigatorConnectivity`

Adaptador de plataforma que segue `navigator.onLine` e os eventos `online` e
`offline`. Indica apenas se o dispositivo tem rede.

```ts
new NavigatorConnectivity(); // opções navigator e eventTarget servem a testes
```

### `HealthCheckConnectivity`

Adaptador de plataforma que considera a API `online` somente quando um endpoint
responde.

```ts
const connectivity = new HealthCheckConnectivity({
  url: 'https://api.example.com/health',
  interval: 30_000, // padrão
  timeout: 5_000, // padrão
  isHealthy: (response) => response.ok, // padrão
});
```

- Com a rede do dispositivo offline (monitor `network`, padrão
  `NavigatorConnectivity`), fica `offline` na hora, sem requisição;
- verifica ao ser ativado, quando a rede volta e a cada `interval`;
- `check()` verifica imediatamente; chamadas simultâneas compartilham a mesma
  requisição;
- falha de rede, timeout ou exceção em `isHealthy` contam como `offline`;
- até a primeira verificação terminar, o estado segue a rede.

### `TanStackConnectivityBridge`

Adaptador de integração que faz o TanStack Query seguir um monitor, por meio do
`onlineManager.setEventListener` (ponto de extensão público do TanStack).

```ts
new TanStackConnectivityBridge(connectivity).connect();
```

O monitor é ativado já em `connect()`, porque o TanStack executa a preparação
na hora. Depois disso, o TanStack continua dono do próprio ciclo de vida: ele
libera o monitor quando nada mais escuta o `onlineManager` e o ativa de novo
quando algo volta a escutar. Queries e mutations com `networkMode: 'online'` pausam sempre que o monitor indicar
`offline`, inclusive com a rede ativa e a API inacessível.

## Hooks e seletores

### `useOfflineStatus(offlineQueryClient)`

Retorna:

- `isOnline`;
- `isRestoring`;
- `queuedMutationCount`;
- `inFlightMutationCount`;
- `failedMutationCount`;
- `hasPendingMutations`;
- `syncMode`;
- `canSync`;
- `sync()`.

### `useQueuedMutations(offlineQueryClient, filters?)`

Retorna uma lista reativa contendo `mutationKey`, `variables`,
`submittedAt` e `meta`. Apenas mutations `pending`, pausadas e habilitadas
pela política offline aparecem.

### `useIsMutationQueued(offlineQueryClient, filters?)`

Versão booleana de `useQueuedMutations()`.

### `isQueuedMutation(offlineQueryClient, mutation)`

Predicado não-React que usa os mesmos critérios da fila.

## Estratégias

### Persistência de queries

- `all`: persiste toda query bem-sucedida, salvo opt-out local;
- `explicit`: exige `meta.offline.persist: true`;
- `custom`: executa `shouldPersistQuery(query)`; somente queries em estado
  `success` são persistidas, em qualquer modo.

Precedência: `meta.offline.persist` → estratégia global.

### Mutations offline

- `all`: habilita toda mutation registrada, salvo opt-out local;
- `explicit`: exige `meta.offline.enabled: true`;
- `custom`: executa `shouldEnableMutation(mutation)`.

Precedência: registro obrigatório → `meta.offline.enabled` → estratégia
global.

### Política pós-sucesso (`mutations.onSuccess`)

`onSuccess(mutation, queryClient)` roda, e é aguardado, após qualquer mutation
bem-sucedida. É o ponto de extensão para regras da aplicação, como invalidar
queries. O pacote não interpreta nenhum `meta` além de `meta.offline`.

```ts
mutations: {
  onSuccess: (mutation, client) =>
    client.invalidateQueries({ queryKey: ['companies'] }),
}
```

## Tipagem de `meta`

O pacote exporta `OfflineQueryMeta` e `OfflineMutationMeta`. A aplicação os
combina com seus próprios campos no `Register` do TanStack Query:

```ts
queryMeta: OfflineQueryMeta & { entities?: Entity[] };
mutationMeta: OfflineMutationMeta & { invalidates?: Entity[] };
```

## Resultado de descarte

```ts
type DiscardQueuedMutationsResult<TVariables> = {
  discarded: QueuedMutationReference<TVariables>[];
  rejected: Array<{
    mutation: QueuedMutationReference<TVariables>;
    reason:
      | 'already-running'
      | 'not-discardable'
      | 'not-offline-enabled'
      | 'not-paused';
  }>;
};
```

Uma rejeição é uma proteção, não uma falha técnica da Promise.
