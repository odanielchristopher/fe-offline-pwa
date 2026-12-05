# Arquitetura

## Princípio central

TanStack Query continua sendo a fonte de verdade para cache, mutations,
tentativas, estados e pausa. O pacote adiciona políticas e integração; ele não
mantém uma fila paralela nem um banco de domínio local.

> Este documento descreve a v1, que continua em uso. A
> [ADR-0001](./adr/0001-fila-propria-de-comandos.md) substitui esse princípio
> por uma fila própria de comandos, e a
> [ADR-0003](./adr/0003-nucleo-sem-dependencias.md) separa núcleo e
> adaptadores. As duas valem para o código novo, que é construído aos poucos
> conforme o [roadmap](./ROADMAP.md); esta seção será atualizada a cada fase.

## Componentes

```text
Projeto consumidor
  ├─ mutationOptions / queryOptions
  ├─ módulo de metadata TanStack
  ├─ PersistQueryClientProvider
  └─ UI e regras de negócio
          │
          ▼
OfflineQueryClient
  ├─ QueryClient + MutationCache
  ├─ políticas de query/mutation
  ├─ sync automático/manual
  ├─ descarte seguro
  └─ OfflineMutationRegistry
          │
          ▼
OfflinePersister
          │
          ▼
IndexedDbPersister
```

O Service Worker não integra este fluxo. Ele mantém apenas o App Shell; dados
de servidor e mutations pertencem ao TanStack Query e ao persister.

## Offline Boot

1. `OfflineQueryClient` inicializa o `onlineManager`;
2. o provider solicita o snapshot ao persister;
3. TanStack Query hidrata queries e mutations;
4. o registry já forneceu as `mutationFn` ausentes no snapshot;
5. `onRestoreSuccess()` sincroniza somente no modo automático.

Inicializar conectividade antes do mount impede que uma abertura já offline
tente executar imediatamente uma mutation restaurada.

## Offline Read

1. uma query bem-sucedida passa pela política de persistência;
2. o provider desidrata o cache;
3. o adapter agrupa eventos em uma janela de throttle;
4. o snapshot mais recente substitui o registro anterior;
5. no próximo boot, a query hidratada pode renderizar sem API.

O pacote não intercepta requests nem guarda respostas de API no Service Worker.

## Offline Write

1. a feature executa uma mutation com `networkMode: 'online'`;
2. TanStack Query a pausa quando considera o cliente offline;
3. a mutation precisa estar registrada e habilitada pela política;
4. o provider persiste a mutation desidratada;
5. hooks projetam seu estado para a interface.

O registry persiste somente a identidade da função por chave. Variáveis e
estado são mantidos pelo snapshot TanStack.

## Synchronization

No modo automático, restore, reconnect e focus podem retomar a fila. No modo
manual, os gatilhos implícitos são bloqueados e apenas `sync()` usa a operação
nativa capturada do TanStack.

`sync()` e `discardQueuedMutations()` compartilham uma fila interna. Isso
estabelece ordem determinística: a operação iniciada primeiro termina antes da
seguinte observar o cache.

## Descarte

Uma mutation só pode ser removida quando:

- está `pending`;
- está pausada;
- está registrada;
- está habilitada para offline;
- possui `meta.offline.discardable: true`.

Após remoção, o pacote salva o cache atual e chama `flush()`. A Promise só
resolve depois que o snapshot sem a mutation está durável.

## Persistência em snapshot único

O adapter grava um `PersistedClient` completo em uma chave. O modelo simplifica
consistência, restauração e descarte, mas gera write amplification proporcional
ao tamanho do cache.

Mitigações atuais:

- throttle;
- coalescência do snapshot mais recente;
- serialização das transações;
- políticas para não persistir dados desnecessários;
- adapter substituível.

A persistência incremental só deve ser adotada após medição com dados reais.

## Conectividade

Primeira peça do núcleo da [ADR-0003](./adr/0003-nucleo-sem-dependencias.md),
em `connectivity/`, e primeiro adaptador de integração, em
`integrations/tanstack-query/`.

```text
NavigatorConnectivity ──► HealthCheckConnectivity ──► TanStackConnectivityBridge ──► onlineManager
 (rede do dispositivo)      (resposta da API)          (setEventListener)             (TanStack Query)
```

1. `NavigatorConnectivity` informa se o dispositivo tem rede;
2. `HealthCheckConnectivity` usa essa informação e, com rede, consulta um
   endpoint da API;
3. a ponte entrega o resultado ao `onlineManager`;
4. a v1 (`OfflineQueryClient`, hooks) continua lendo o `onlineManager`, sem
   alteração.

Na aplicação de demonstração, a configuração fica em
`src/shared/lib/query-client.ts`.

A fronteira do núcleo é verificada pelo ESLint: arquivos em `connectivity/` não
podem importar TanStack, React, a aplicação hospedeira nem adaptadores de
integração.
