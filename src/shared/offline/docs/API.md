# API pública

O contrato público é definido por `src/shared/offline/index.ts`. Assinaturas
detalhadas, parâmetros, retornos, exemplos e observações também estão
disponíveis via IntelliSense nos comentários TSDoc do código.

## Classes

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
