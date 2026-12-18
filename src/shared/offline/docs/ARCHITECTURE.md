# Arquitetura

## Escritas por comando

O TanStack Query mantém o cache de leitura da demonstração. Para escritas,
Usuários usa a fila de comandos e Empresas segue com mutations pausadas no
snapshot v1. Ambos os fluxos consultam o monitor de conectividade.

```text
Usuários -> TanStackOfflineAdapter -> OfflineEngine (fachada: chamadores e eventos)
                                         |
                                     SyncEngine (orquestra uma passagem)
              ┌──────────────┬───────────┼──────────────┬───────────────┐
   EligibilityEvaluator  SyncScheduler  TransportDispatcher  RetryPolicy
   (quem pode sair)      (quando olhar) (envio e validação)  (backoff ou falha)
              |               |              |
        CommandRegistry  Connectivity +  SyncTransport -> API
                         SyncPauseSource
                                         |
                              CommandQueue -> OfflineStorage
```

Cada peça do `SyncEngine` tem uma responsabilidade. `EligibilityEvaluator` é
puro e decide a elegibilidade de cada comando, tanto para enviar quanto para
a inspeção, então as duas nunca divergem. `SyncScheduler` assina fila,
conectividade e pausa e acorda o motor no fim do backoff. `TransportDispatcher`
chama o transporte e exige um resultado por ID. `RetryPolicy` classifica o
erro e decide entre nova tentativa e falha terminal.

`OfflineEngine` também mantém um `CommandRegistry` interno. Declarar a
mutation registra sua função de execução. `useCommands` observa o snapshot de
`CommandQueue` e permite que as telas acompanhem comandos pendentes, falhos e
em envio.

1. A mutation enfileira uma intenção JSON. Em `server`, aguarda a resposta.
   Em `local`, resolve após a gravação.
2. O motor consulta o monitor e seleciona cabeças elegíveis por sequência.
   A configuração usa uma fila única ou uma cabeça por faixa. O motor relê
   os registros e abre um envio pelo transporte unitário ou em lote.
3. Ao confirmar, o motor remove o comando e emite `completed`. A aplicação
   usa o `onSuccess` global do `MutationCache` quando alguém aguardava a API
   e `onBackgroundSuccess` quando a confirmação chega em segundo plano. A
   mesma política lê `meta.invalidates` nos dois caminhos.
4. Uma falha transitória registra o prazo de reenvio no comando. Falhas
   terminais ficam visíveis por padrão. A aplicação configura a classificação,
   a remoção em casos específicos e as ações da interface. Consulte a
   [máquina de estados](./COMMAND_STATES.md).

A demonstração restaura a fila no boot. O banco `sistema-fidelizacao-commands`
guarda cada comando em `records` sob a chave composta `[coleção, id]`. O banco
`sistema-fidelizacao` continua guardando o snapshot de leitura e de Empresas.
O botão **Sincronizar** aciona os dois fluxos. Dentro da fila de comandos, a
sequência determina a ordem dentro de cada faixa. A demonstração ativa
faixas por usuário, usa os endpoints unitários existentes e oferece ações
para os comandos com falha.

## Inspeção do motor

```text
OfflineDevTools → OfflineInspector ─┬→ OfflineEngine.inspect() → SyncEngine → EligibilityEvaluator
                                    ├→ InspectionHistory ← eventos do motor e da fila
                                    ├→ WarningEvaluator (puro)
                                    └→ OfflineEngine.inspectStorage() → CommandQueue
SyncPause (SyncPauseSource) → SyncScheduler
```

O agendador usa a mesma avaliação para enviar e para explicar a
elegibilidade, e `inspect()` resume cada faixa em `lanes`. O inspetor não
deduz transições: o histórico registra `enqueued` da fila e `dispatched`,
`completed`, `retryScheduled`, `failed`, `reopened` e `discarded` emitidos pelo
motor. `WarningEvaluator` lê a inspeção e devolve os avisos e o próximo prazo.
A leitura do armazenamento passa pelas operações serializadas da coleção
`commands`.

A PWA inicia a coleta antes de restaurar e habilita o painel em
desenvolvimento. A pausa segura novos envios de Usuários. O monitor real
continua alimentando a ponte do TanStack, as consultas e Empresas. Usuários
lê `getSyncSnapshot().canDispatch` em vez de consultar a pausa.

O painel React fica em `devtools/react`, dividido em casca, cabeçalho de
estado, visão da fila (faixas ou comandos), detalhe, avisos, histórico e
armazenamento. Textos e tons de cada estado ficam em `presentation.ts`. O
estilo é Tailwind com prefixo `oq:` e tema próprio
([ADR-0008](./adr/0008-estilo-do-devtools-com-tailwind-isolado.md)).

## Componentes da v1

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

### Offline Boot

1. `OfflineQueryClient` inicializa o `onlineManager`;
2. o provider solicita o snapshot ao persister;
3. TanStack Query hidrata queries e mutations;
4. o registry já forneceu as `mutationFn` ausentes no snapshot;
5. `onRestoreSuccess()` sincroniza somente no modo automático.

Inicializar conectividade antes do mount impede que uma abertura já offline
tente executar imediatamente uma mutation restaurada.

### Offline Read

1. uma query bem-sucedida passa pela política de persistência;
2. o provider desidrata o cache;
3. o adapter agrupa eventos em uma janela de throttle;
4. o snapshot mais recente substitui o registro anterior;
5. no próximo boot, a query hidratada pode renderizar sem API.

O pacote não intercepta requests nem guarda respostas de API no Service Worker.

### Offline Write

1. a feature executa uma mutation com `networkMode: 'online'`;
2. TanStack Query a pausa quando considera o cliente offline;
3. a mutation precisa estar registrada e habilitada pela política;
4. o provider persiste a mutation desidratada;
5. hooks projetam seu estado para a interface.

O registry persiste somente a identidade da função por chave. Variáveis e
estado são mantidos pelo snapshot TanStack.

### Synchronization

No modo automático, restore, reconnect e focus podem retomar a fila. No modo
manual, os gatilhos implícitos são bloqueados e apenas `sync()` usa a operação
nativa capturada do TanStack.

`sync()` e `discardQueuedMutations()` compartilham uma fila interna. Isso
estabelece ordem determinística: a operação iniciada primeiro termina antes da
seguinte observar o cache.

### Descarte

Uma mutation só pode ser removida quando:

- está `pending`;
- está pausada;
- está registrada;
- está habilitada para offline;
- possui `meta.offline.discardable: true`.

Após remoção, o pacote salva o cache atual e chama `flush()`. A Promise só
resolve depois que o snapshot sem a mutation está durável.

### Persistência em snapshot único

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

A fronteira do núcleo é verificada pelo ESLint: arquivos em `connectivity/`, `storage/`, `commands/` e `engine/` não
podem importar TanStack, React, a aplicação hospedeira nem adaptadores de
integração.
