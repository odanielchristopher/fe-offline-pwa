# Arquitetura

## Escritas por comando

O TanStack Query mantém o cache de leitura da demonstração. Para escritas,
Usuários e Vistorias usam a fila de comandos e Empresas segue com mutations
pausadas no snapshot v1. Ambos os fluxos consultam o monitor de conectividade.

```text
Usuários -> TanStackOfflineAdapter -> OfflineEngine (fachada: monta as peças e expõe a API)
                                          |
        ┌──────────────────┬──────────────┼────────────────┬──────────────────┐
  CommandWriter     lifecycle/            owner/          sync/SyncEngine   PendingCallers
  (enqueue, send)   RecordLifecycle       OwnerTransitions  (orquestra uma   (quem espera
                    CommandUpgrader       OwnerScope         passagem)        o resultado)
                    RetiredTypes                               |
                    CommandMigrator                            |
                    ExpiryEvaluator                            |
              ┌──────────────┬───────────────┬─────────────────┼───────────────┐
   EligibilityEvaluator  SyncScheduler  TransportDispatcher  RetryPolicy   SyncOutcomes
   (quem pode sair)      (quando olhar) (envio e validação)  (backoff ou   (chamadores
                                                              falha)        e eventos)
              |               |              |
        CommandRegistry  Connectivity +  SyncTransport -> API
                         SyncPauseSource
                                          |
              CommandQueue (QueueState + CommandStore) -> OfflineStorage
```

`OfflineEngine` é a fachada: monta as peças no construtor e repassa cada
chamada pública. As operações que mudam a fila passam por um único
`SerialOperations`, então escrita, edição, envio, preparo, reenvio e descarte nunca
se cruzam. As pastas separam as responsabilidades:

- `lifecycle/` mantém os comandos gravados num estado que o código atual
  envia: migra o formato, aplica tipos aposentados e validade e diz quem
  espera handler;
- `owner/` troca e limpa o dono da fila, uma transição por vez;
- `sync/` faz uma passagem de envio e transforma o resultado em chamadores
  liquidados e eventos (`SyncOutcomes`).

`CommandQueue` também é uma fachada. `CommandStore` lê e grava a coleção atual
no `OfflineStorage`, `QueueState` publica o snapshot que telas e motor observam
e funções puras em `command-records.ts` montam, corrigem e regravam cada
registro. A fila só publica uma mudança depois que a gravação termina.

Editar um comando já enviado troca o seu ID em duas gravações: primeiro o novo,
com `supersedes`, depois a exclusão do antigo. A edição vale a partir da
primeira. `withoutSuperseded` tira o antigo da carga e da contagem, e
`CommandStore` sempre apaga o antecessor antes do sucessor. Assim, mesmo que uma
exclusão falhe, o conteúdo antigo não volta à fila.

Editar e compactar também recalculam as dependências. Antes de gravar,
`CommandEditor` confere se o comando ainda poderia sair: por faixas,
`waitsForItself` procura uma espera em círculo; no FIFO global, um registro citado
não pode depender de uma escrita que está atrás.

`ServerIds` guarda a correspondência entre o ID do aparelho e o do servidor numa
coleção própria (`server-ids`, ou `server-ids:<dono>`), com leitura em memória.
`ServerIdAssigner` lê o ID da resposta e o grava, e só então `CommandSettler` remove o
comando. Um registro com ID conhecido não segura outros comandos: elegibilidade,
validade, descarte de tipo aposentado e recusas de edição consultam a mesma tabela.

`CommandSelectors` aplica as funções `subject`, `lane` e `dependsOn` do tipo e troca um ID
do servidor pelo ID que o aparelho deu ao registro. Gravação, edição, compactação e
preparo dos comandos antigos passam por ele, então os dois IDs dão o mesmo assunto.

Um comando pode ter sido gravado com o ID do servidor antes de o motor conhecê-lo. Ao
aprender o ID, `SubjectAligner` regrava o assunto e a faixa desses comandos, antes de a
criação sair da fila. O preparo da fila repete a conferência, para o caso de a página ter
fechado no meio.

`MissingServerIds` age quando o comando que traria um ID vai sair da fila sem ele: marca
antes os que precisam do ID como falha `dependency`. Descarte, vencimento, remoção pela
política de falhas e resposta sem ID passam por ele. Reenvio e edição o consultam para
recusar um comando que ainda cita o registro.

`IdResolver` lê essa tabela para converter IDs. A cada envio, `SyncEngine` pede a ele
uma conversão por comando, que acompanha quais IDs o handler converteu para avisar
sobre os esquecidos. `engine.resolveId` usa a consulta simples, que nunca acusa um ID
pendente.

Cada peça do `SyncEngine` tem uma responsabilidade. `EligibilityEvaluator` é
puro e decide a elegibilidade de cada comando, tanto para enviar quanto para
a inspeção, então as duas nunca divergem. Por faixas, uma cabeça com `dependsOn`
só sai quando `findBlocker`, em `command-dependencies.ts`, não acha escritas
anteriores dos registros que ela cita. O índice por assunto é montado no máximo
uma vez por avaliação, então o custo segue linear no tamanho da fila. `SyncScheduler` assina fila,
conectividade e pausa e acorda o motor no fim do backoff. `TransportDispatcher`
chama o transporte e exige um resultado por ID. `RetryPolicy` classifica o
erro e decide entre nova tentativa e falha terminal. `CommandSettler` aplica
cada resultado ao comando: remove, agenda o reenvio ou guarda a falha
terminal. `SyncReadiness` diz se um envio pode sair agora e publica o
`SyncSnapshot` que a interface lê. O próprio `SyncEngine` coordena a passagem:
junta pedidos, respeita o alvo, grava a tentativa de cada comando antes do
transporte e despacha em rodadas.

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
guarda cada comando em `records` sob a chave composta `[coleção, id]`, com uma
coleção por técnico (`commands:<técnico>`). O banco
`sistema-fidelizacao` continua guardando o snapshot de leitura e de Empresas.
O botão **Sincronizar** aciona os dois fluxos. Dentro da fila de comandos, a
sequência determina a ordem dentro de cada faixa. A demonstração ativa
faixas por usuário, usa os endpoints unitários existentes e oferece ações
para os comandos com falha.

## Ciclo de vida do registro

A [ADR-0010](./adr/0010-formato-e-ciclo-de-vida-do-registro.md) define o que
acontece com um comando gravado quando o app muda, envelhece ou troca de
usuário. Tudo é opcional: sem configuração, o motor se comporta como antes.

```text
restauração ou troca de dono
  → migração dos tipos já declarados, assunto e faixa     CommandMigrator (puro)
  → tipos aposentados (da cauda da faixa para a frente)   CommandRegistry.isRetired
  → validade                                              ExpiryEvaluator (puro)
  → espera por handler (missing-type ou newer-version)    CommandRegistry.resolve
```

- **Versão e migração.** O comando gravado leva `version`. Ao declarar um tipo,
  o motor converte os comandos de versão anterior com os passos de `migrate`,
  um por versão, e os regrava mantendo ID, sequência e faixa. `replaces` faz o
  mesmo com nomes antigos. Um passo que falha leva o comando a `failed`, e um
  comando de versão mais nova que o código espera por handler.
- **Assunto e faixa.** `selectAddress`, em `command-subject.ts`, é a única
  regra que dá o assunto e a faixa de um comando, tanto ao enfileirar quanto ao
  completar registros antigos. Sem `lane` declarada, a faixa vem do assunto
  ([ADR-0015](./adr/0015-assunto-edicao-e-compactacao.md)).
- **Edição e compactação.** `CommandEditor` diz quais comandos aceitam conteúdo
  novo e o grava. `CommandCompactor` procura, na faixa, o comando que recebe uma
  escrita repetida e usa o editor para gravá-la. `CommandWriter` só cria um
  comando quando a busca não encontra nenhum. A busca percorre a fila em memória,
  sem índice: com 5.000 comandos em 100 assuntos, juntar por função custou
  0,2 ms a mais por escrita; com os 5.000 no mesmo assunto e nenhum par, 9 ms
  (Node, `MemoryStorage`, máquina de desenvolvimento).
- **Tipos aposentados.** `retiredTypes` diz se os comandos de um tipo removido
  são descartados ou falham. O descarte só remove o último comando da faixa,
  para não liberar os seguintes fora de ordem
  ([ADR-0011](./adr/0011-descarte-de-tipo-aposentado-respeita-a-faixa.md)).
- **Validade.** `ExpiryEvaluator` decide quais comandos pendentes, fora de
  envio, passaram da idade máxima. O motor avalia na restauração, no início de
  cada passagem e no prazo do próximo vencimento, agendado pelo
  `SyncScheduler`. Um comando vencido não é reenviado
  ([ADR-0012](./adr/0012-comando-vencido-so-pode-ser-descartado.md)), mas uma
  edição o recupera, porque renova a idade
  ([ADR-0016](./adr/0016-dependencias-e-ids-temporarios.md#edição)).
- **Dono da fila.** `OwnerScope` guarda o dono atual e o último gravado no
  aparelho e dá a coleção de cada dono. `setOwner` segura novos envios, espera
  o envio em curso, pergunta a `onChange` o que fazer com os dados do dono
  anterior, rejeita quem ainda aguardava resultado e troca a coleção da fila.
  `clearOwner` apaga a coleção e chama `clear` em cada `OwnerScopedStore`; o
  resultado de um envio abandonado é ignorado.
- **Relatório.** `SyncReportBuilder` acompanha a passagem e monta o
  `SyncReport`, que `sync()` devolve e o evento `syncCompleted` entrega.

A migração vem primeiro porque é ela que dá a faixa de cada comando, e os
descartes de aposentados e vencidos só removem o último da faixa. Um comando
que ainda espera o seu tipo não tem faixa e conta como seguinte de qualquer
uma.

As operações que mudam a fila passam pela mesma fila interna de operações do
motor, então restauração, troca de dono, descarte e liquidação de um envio
nunca disputam o mesmo comando.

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
`completed`, `retryScheduled`, `failed`, `reopened`, `compacted`, `edited`,
`migrated`, `retired`, `expired`, `discarded` e `serverIdAssigned` emitidos pelo
motor. O último fala de um registro, não de um comando, e por isso `InspectionEvent` é
uma união de `CommandTransition` e `ServerIdTransition`. `WarningEvaluator` lê a
inspeção e devolve os avisos e o próximo prazo. A leitura do armazenamento passa pelas operações serializadas da coleção do
dono atual.

A PWA inicia a coleta antes de restaurar e habilita o painel em
desenvolvimento. A pausa segura novos envios de Usuários. O monitor real
continua alimentando a ponte do TanStack, as consultas e Empresas. Usuários
lê `getSyncSnapshot().canDispatch` em vez de consultar a pausa.

O painel React fica em `devtools/react`, dividido em casca, cabeçalho de
estado, visão da fila (faixas ou comandos), detalhe, avisos, histórico e
armazenamento. As áreas com estado ou regras têm pasta própria (`shell/`,
`queue/`, `lanes/`, `detail/` e `storage/`) e separam regras puras, controller
e apresentação
([ADR-0014](./adr/0014-componentes-do-painel-com-controller.md)): a lista de
faixas, por exemplo, tem `lane-overview.ts` (ordenar, buscar, agrupar),
`useLaneListController` (busca e filtro digitados) e `LaneList` (só JSX).
Cabeçalho, histórico e avisos não têm estado e ficam soltos em
`devtools/react`.
Textos, tons e formatos ficam em `presentation/`, um arquivo
por assunto: tons, estados, eventos, formatos, a linha de cada comando, a
explicação do detalhe, os avisos, o estado do motor, o armazenamento e as
cores do JSON. O estilo é Tailwind com
prefixo `oq:` e tema próprio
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
