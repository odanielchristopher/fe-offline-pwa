# API pública

O contrato público do motor e da v1 fica em `src/shared/offline/index.ts`.
As entradas optativas de desenvolvimento ficam em `devtools/index.ts` e
`devtools/react/index.ts`. Assinaturas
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
A coleção padrão é `commands`; com `collection: null`, a fila começa sem
coleção e `enqueue` rejeita. Cada comando tem `id`, `type`, `payload`,
`status`, `attempts`, `createdAt`, `sequence` e os campos opcionais
`version`, `subject`, `lane`, `lastError`, `retryAttempts` e `nextAttemptAt`. Um registro
sem `version` está na versão 1. `attempts` conta os envios iniciados e é gravado
antes de cada um; `retryAttempts` conta as falhas do ciclo atual.

- `restore()` lê os registros, ordena pela sequência e prepara a próxima.
- `enqueue(type, payload, { version?, subject?, lane? })` grava e devolve um comando
  pendente. `version` é 1 quando omitida.
- `inspectStored()` lê somente a coleção de comandos do adaptador, em série com
  as operações da fila. Devolve `collection`, `durability` e `commands` em ordem
  de sequência. `getDurability()` consulta a garantia declarada pelo adaptador.
- `list()` e `get(id)` leem a fila em memória. Trate os dados como somente leitura.
- `update(id, patch)` grava status, detalhes da falha e prazo de reenvio.
- `remove(id)` apaga um comando depois do commit.
- `setSending(id | null)` sinaliza o envio em curso em memória.
- `subscribe(listener)` observa eventos e devolve uma função de cancelamento.
- `getSnapshot()` devolve `commands`, `sendingIds` e `waitingForHandler`.
  No FIFO global, `sendingIds` tem no máximo um ID.
  A referência muda quando a fila publica uma alteração.

Consulte a [máquina de estados](./COMMAND_STATES.md) para acompanhar o ciclo
de vida de um comando.

### `OfflineEngine`

Configure armazenamento e monitor de conectividade no construtor. O gerador
de ID usa `crypto.randomUUID()` e, sem ele, um UUID v4 de
`crypto.getRandomValues()`. Sem nenhum dos dois, a construção lança um erro
pedindo `generateId`. Os IDs precisam ser únicos entre aparelhos, por causa da
[idempotência no servidor](./IDEMPOTENCY.md).

- `define({ type, execute, subject?, lane?, dependsOn?, serverId?, compact?, version?, migrate?, replaces?, expiry? })`
  registra uma definição por tipo. `execute(payload, { commandId })` recebe a identidade
  persistida. `subject(payload, { commandId })` diz qual entidade
  o comando altera (ver [Assunto](#assunto)). `lane(payload, { commandId })`
  seleciona a faixa como texto. `dependsOn` está em
  [Dependências](#dependências) e `compact`, em [Compactação](#compactação).
  `version`, `migrate` e `replaces` estão em
  [Versão do payload](#versão-do-payload-e-migração) e
  [Tipos renomeados e aposentados](#tipos-renomeados-e-aposentados).
  `expiry` está em [Validade](#validade).
- `restore()` restaura o armazenamento. O padrão `missingHandler: 'wait'`
  aguarda definições futuras. Em `strict`, a restauração rejeita se faltar
  um handler. Uma definição tardia pode preencher a faixa de um registro
  antigo ou criado antes de esse handler ser conhecido.
- `enqueue(type, payload)` confirma ao gravar e registra a versão declarada
  do tipo. Declare o tipo antes de enfileirar: sem declaração, o comando é
  gravado na versão 1. `send<R>(type, payload)`
  grava primeiro e aguarda o resultado remoto.
- `sync({ target? })` envia comandos elegíveis e compartilha a Promise entre
  chamadas simultâneas. A passagem termina quando não houver trabalho pronto,
  e a Promise resolve com o [relatório](#relatório-da-passagem).
  Com `target`, envia só esse comando, e só se ele for a cabeça pronta da
  faixa. Os seguintes esperam a próxima passagem.
- `retry(id)` reabre um comando com falha e reinicia o orçamento de retry.
  Conserva o ID e o contador total de tentativas. Em modo manual, chame
  `sync()` para enviar.
- `getOwner()`, `setOwner(owner | null)` e `clearOwner(owner)` estão em
  [Dono da fila](#dono-da-fila).
- `canRetry(id)` informa se `retry(id)` aceita o comando: ele falhou, não
  venceu, não tem tipo aposentado nem precisa de um
  [ID que não vai chegar](#quando-o-id-não-chega). Use-o para decidir se a interface
  mostra a ação de reenviar. Um comando vencido ainda aceita [edição](#edição).
- `discard(id)` remove um comando fora de envio e, após o commit, rejeita
  quem aguarda com `CommandDiscardedError`.
- `edit(id, payload)` está em [Edição](#edição).
- `commandsOf(filtro)` e `discardSubject(assunto)` estão em
  [Assunto](#assunto).
- `getSyncSnapshot()` expõe `isSyncing`, `readyCount`, `nextAttemptAt` e
  `canDispatch`. `canDispatch` é verdadeiro quando o motor está iniciado,
  online e sem pausa: uma cabeça pronta sairia agora. Use-o em vez de
  combinar conectividade e pausa na aplicação. `subscribeSync(listener)`
  avisa sobre mudanças desse snapshot.
- `subscribe(listener)` observa `dispatched`, `completed`, `networkError`,
  `retryScheduled`, `failed`, `reopened`, `edited`, `compacted`, `discarded`, `waitingForHandler`,
  `serverIdAssigned`, `handlerAvailable`, `migrated`, `retired`, `expired`, `ownerChanged`,
  `ownerCleared`, `syncCompleted` e `syncError`. `dispatched` traz `attempt`,
  o número da tentativa que começa, já gravado em `command.attempts`. `reopened` sai de `retry(id)`. Em
  `completed`, `awaited` informa se alguém aguardava a resposta nessa sessão.
  `waitingForHandler` traz `reason`: `missing-type` ou `newer-version`.
  `migrated` traz o comando regravado, `fromType` e `fromVersion`. `retired`
  traz o comando e a ação aplicada. `expired` também. `ownerChanged` traz
  `owner` e `previous`; `ownerCleared`, o dono e os comandos apagados.
  `serverIdAssigned` está em [ID do servidor](#id-do-servidor).
  `syncCompleted` traz o `report` de cada passagem.
- `on(type, listener)` observa um só tipo de evento, com os campos dele já
  inferidos, e devolve a função de cancelamento:

  ```ts
  const stop = engine.on('failed', ({ command, error }) =>
    report(command, error),
  );
  ```

- `dispose()` cancela os timers e inscrições. Um envio que já iniciou ainda
  pode registrar seu resultado.

#### Fila, posição e faixas

O motor tem **uma fila só**. Cada comando recebe uma posição (`sequence`) ao entrar, numa
numeração única para a fila inteira, e a mantém até sair. A **faixa** é só uma etiqueta
gravada no comando: não é outra fila e não tem numeração própria.

Sem conexão, o técnico responde um item da vistoria A, cadastra um local, abre a vistoria
B nele, responde um item dela e corrige o nome do local:

| Posição | Comando                      | Faixa (etiqueta) | Depende de             |
| ------- | ---------------------------- | ---------------- | ---------------------- |
| 1       | responder item da vistoria A | `inspection:A`   |                        |
| 2       | criar local `tmp-1`          | `site:tmp-1`     |                        |
| 3       | criar vistoria B no `tmp-1`  | `inspection:B`   | local `tmp-1`, até a 2 |
| 4       | responder item da vistoria B | `inspection:B`   |                        |
| 5       | renomear local `tmp-1`       | `site:tmp-1`     |                        |

`sync.order` decide como a etiqueta é usada no envio:

| Rodada | `fifo` (padrão) | `lanes`                                                       |
| ------ | --------------- | ------------------------------------------------------------- |
| 1      | 1               | 1 e 2: a menor posição de cada faixa; a 3 espera a 2          |
| 2      | 2               | 3 e 5: o local já existe, e a 5 virou a primeira da sua faixa |
| 3      | 3               | 4: a vistoria B já existe                                     |
| 4      | 4               |                                                               |
| 5      | 5               |                                                               |

- No `fifo`, a etiqueta é ignorada, e uma falha na posição 1 segura todas as outras.
- Em `lanes`, uma falha na posição 1 segura só a faixa `inspection:A`.
- A posição 3 espera a 2, de **outra faixa**. As duas podem ser comparadas porque a
  numeração é a mesma para a fila inteira. É assim que [`dependsOn`](#dependências)
  funciona.
- "Até a 2" (`upTo`) é a última posição da fila quando a vistoria foi gravada. Por isso a
  5, escrita depois sobre o mesmo local, não segura a vistoria.

#### Assunto

O assunto é a entidade que um comando altera. Ele é opcional:

```ts
engine.define({
  type: 'inspections.answer',
  subject: ({ uid }) => ({ entity: 'inspection', id: uid }),
  execute: answer,
});
```

- `entity` e `id` são textos não vazios. Com outro valor, `enqueue` rejeita e
  nada é gravado. Uma criação sem ID próprio pode usar o `commandId`.
- O comando grava o assunto em `subject`.
- Sem `lane`, a faixa vem do assunto: `inspection:42`, com cada parte
  codificada. Declare `lane` só quando a ordem de envio for outra. As faixas só
  têm efeito com `sync.order: 'lanes'`.
- Um tipo sem `lane` que ganha assunto sai da faixa padrão: os seus comandos
  deixam de esperar pelos outros tipos.
- Comandos gravados antes da declaração recebem o assunto quando o tipo é
  declarado, depois da migração. O assunto e a faixa já gravados não mudam.
- Se `subject` ou `lane` lança erro num comando já gravado, só ele vira falha
  terminal.

Consulte e descarte por assunto:

```ts
engine.commandsOf({ entity: 'inspection', id: '42' }); // uma vistoria
engine.commandsOf({ entity: 'inspection' }); // todas as vistorias

const { discarded, sending } = await engine.discardSubject({
  entity: 'inspection',
  id: '42',
});
```

- `commandsOf` segue a ordem da fila e inclui comandos com falha e de tipos
  ainda não declarados. Em telas, use a mesma regra no seletor de
  `useCommands`: `({ commands }) => filterBySubject(commands, filtro)`. Se os registros
  usam IDs temporários, prefira `() => engine.commandsOf(filtro)`
  ([motivo](#um-registro-com-dois-ids)).
- `discardSubject` exige o `id` e rejeita sem ele. Para a entidade inteira,
  percorra o resultado de `commandsOf`.
- Um comando em envio não é descartado. Os IDs voltam em `sending`, e a
  aplicação decide o que fazer com eles. Se a API o recusar, ele continua na
  fila.
- O descarte vai do último para o primeiro e emite um `discarded` por comando.
  Quem aguardava recebe `CommandDiscardedError`.

#### Dependências

Um comando pode citar outro registro que ainda tem escritas na fila, como uma
vistoria aberta num local cadastrado sem conexão. O tipo declara esses registros:

```ts
engine.define({
  type: 'inspections.create',
  subject: ({ uid }) => ({ entity: 'inspection', id: uid }),
  dependsOn: ({ siteId }) => [{ entity: 'site', id: siteId }],
  execute: createInspection,
});
```

- No modo por faixas, o comando espera as escritas daqueles registros que já
  estavam na fila quando o seu conteúdo foi gravado. As feitas depois não o
  seguram.
- Uma escrita com falha continua na fila, e o comando continua esperando até ela
  ser reenviada, editada ou descartada.
- No FIFO global, a ordem da fila já garante a dependência, e nada muda.
- A função devolve uma lista de assuntos, vazia quando não há dependência. Com
  outro valor, `enqueue` rejeita e nada é gravado.
- O próprio assunto é ignorado, porque a sua ordem é a da faixa.
- Só contam as escritas de tipos que declaram `subject`.
- O comando grava em `dependsOn` cada registro e, em `upTo`, a última sequência
  dele que o segura. Comandos gravados antes da declaração os recebem quando o
  tipo é declarado.
- [Editar](#edição) e [compactar](#compactação) recalculam as dependências. Um
  registro que o conteúdo anterior já citava mantém o seu limite, e um registro
  novo segura o comando por tudo o que já está na fila.
- `engine.inspect()` mostra `waiting-for-dependency`, com o comando mais antigo
  que o segura em `blockerId`.
- Um comando vencido ou de tipo aposentado de que outro depende vira falha, mesmo
  com a ação `discard`.

As decisões estão na [ADR-0016](./adr/0016-dependencias-e-ids-temporarios.md).

#### ID do servidor

Um registro criado sem conexão usa um ID temporário, gerado no aparelho. Quando só o
servidor cria o definitivo, o tipo declara onde ele vem na resposta:

```ts
engine.define({
  type: 'sites.create',
  subject: ({ id }) => ({ entity: 'site', id }),
  serverId: (site) => site.id,
  execute: createSite,
});
```

| Momento                            | Comandos na fila                               | Tabela de IDs  |
| ---------------------------------- | ---------------------------------------------- | -------------- |
| Sem conexão                        | criar local `tmp-1`, criar vistoria em `tmp-1` | vazia          |
| O servidor cria o local com o `42` | criar vistoria em `tmp-1`, já liberada         | `tmp-1` → `42` |

- O motor grava a correspondência antes de remover o comando. Se a gravação falhar ou
  a página fechar entre as duas, o comando é reenviado com o mesmo `commandId`.
- Conhecido o ID, as escritas daquele registro não seguram mais ninguém, mesmo que
  outras ainda estejam na fila.
- `serverId` é opcional, exige `subject` e devolve um texto não vazio. Declare-o só no
  tipo que [cria o registro](#quando-o-id-não-chega). Converta um ID
  numérico com `String`.
- Se a API aceita o ID do aparelho, devolva esse mesmo ID. Os dependentes são liberados
  na primeira resposta.
- Se a função lança erro ou não devolve um texto, o comando conclui, porque o servidor
  já o aplicou, um aviso aparece em desenvolvimento, e os comandos que
  [precisam do ID](#quando-o-id-não-chega) falham.
- Se o registro já tem outro ID do servidor, fica o primeiro, com um aviso.
- O evento `serverIdAssigned` traz `entity`, `localId` e `serverId`, só quando os dois
  IDs são diferentes. Ele vem antes de `completed`.
- A correspondência não tem prazo. Com a opção `owner`, cada dono tem a sua, e
  `clearOwner` a apaga.

#### Conversão de IDs

O payload gravado nunca é reescrito: a vistoria continua citando `tmp-1` na fila. O
handler converte os IDs ao falar com o servidor:

```ts
engine.define({
  type: 'inspections.create',
  subject: ({ uid }) => ({ entity: 'inspection', id: uid }),
  dependsOn: ({ siteId }) => [{ entity: 'site', id: siteId }],
  execute: (payload, { resolveId }) =>
    http.post('/inspections', {
      ...payload,
      siteId: resolveId('site', payload.siteId), // 'tmp-1' vira '42'
    }),
});
```

- `resolveId(entity, id)` devolve o ID do servidor. Um ID sem correspondência volta
  igual, então pode ser chamado também para registros que já existiam.
- **Erro:** no modo por faixas, `resolveId` lança um erro se o tipo não declara o
  registro em `dependsOn` e ainda há na fila um comando que pode trazer o ID dele. O
  motor não sabe se o ID citado é temporário ou já é o do servidor, então a mensagem
  explica os dois casos. A declaração resolve ambos:
  - ID temporário: o comando espera o ID do servidor;
  - ID do servidor: o comando sai depois da escrita que está na fila e mantém o ID.

  O erro passa por `classifyError`, como qualquer outro do handler; sem uma política, é
  uma falha terminal.

- **Aviso em desenvolvimento:** se o assunto ou uma dependência do comando já tinha
  outro ID no servidor e o handler não o converteu, um aviso cita o tipo, o registro e
  como corrigir.
- No adaptador TanStack, `resolveId` vem no segundo argumento de `mutationFn`. Em
  `BatchSyncTransport`, vem em cada comando entregue a `submit` e não entra no JSON. Um
  `SyncTransport` próprio o recebe em cada item e o repassa a `execute`.

Fora do envio, `engine.resolveId(entity, id)` faz a mesma conversão sem lançar erro
quando o ID ainda é desconhecido. Serve a uma tela ou a um link que guarda o temporário:

```ts
const stop = engine.on('serverIdAssigned', ({ entity, localId, serverId }) => {
  if (entity === 'site' && localId === id) navigate(`/locais/${serverId}`);
});
```

Ele responde depois de `restore()` e só pelo dono atual.

#### Um registro com dois IDs

Depois do envio, a leitura traz o local como `42`, mas ainda pode haver escritas dele
na fila como `tmp-1`. O motor trata os dois como o mesmo registro:

| Posição | Comando                   | Assunto gravado | Faixa        |
| ------- | ------------------------- | --------------- | ------------ |
| 5       | renomear `tmp-1` para "A" | `site`, `tmp-1` | `site:tmp-1` |
| 6       | renomear `42` para "B"    | `site`, `tmp-1` | `site:tmp-1` |

Na mesma faixa, "A" sai antes de "B". Em faixas separadas, uma falha de "A" deixaria "B"
sair na frente, e o reenvio de "A" apagaria o nome mais novo.

- Um comando novo escrito como `42` recebe o assunto e a faixa de `tmp-1`. O payload não
  muda, e o handler continua usando `resolveId`, que devolve `42` igual.
- `commandsOf`, `discardSubject` e `dependsOn` aceitam qualquer um dos dois IDs. Editar e
  compactar também: trocar `tmp-1` por `42` no payload não muda o assunto.
- `filterBySubject` compara o que está gravado e não conhece a correspondência: com `42`,
  não acha os comandos acima.
- Uma escrita feita como `42` antes de o motor conhecer a correspondência, possível quando
  a resposta da criação se perde, passa para o assunto e a faixa de `tmp-1` assim que o ID
  é conhecido. O payload e a posição não mudam.
- Uma `lane` declarada pela aplicação não é alterada. Se ela usa o ID do registro,
  converta-o na aplicação.

#### Quando o ID não chega

Se o comando que traria o ID sai da fila sem ele, os que precisam do ID não têm como ser
enviados. O motor não os descarta: eles viram falha, à espera de uma decisão.

| Comando                     | Depois de descartar "criar local `tmp-1`" | Saída                           |
| --------------------------- | ----------------------------------------- | ------------------------------- |
| renomear local `tmp-1`      | falha `dependency`                        | descartar                       |
| criar vistoria em `tmp-1`   | falha `dependency`                        | escolher outro local, descartar |
| responder item da vistoria  | espera a vistoria, que está à frente      | segue a decisão da vistoria     |
| criar vistoria no local `7` | não muda                                  |                                 |

- O ID se perde quando o comando é descartado, vence, é removido por `onTerminalFailure` ou
  conclui com uma resposta sem ID. Uma criação recusada que fica na fila ainda pode ser
  reenviada, e os outros continuam esperando.
- `lastError.kind` é `dependency`, e `lastError.missing` traz o registro que falta. Quem
  aguardava recebe `CommandDependencyError`. O evento é `failed`, emitido antes do
  `discarded`. Essas falhas não entram no relatório da passagem.
- `retry(id)` rejeita e `canRetry(id)` é falso enquanto o ID não for conhecido.
- `edit(id, payload)` aceita um conteúdo que não cita mais o registro que falta. Um comando
  sobre o próprio registro só pode ser descartado.
- Nada muda se o ID já é conhecido, se outro comando da fila ainda pode trazê-lo ou se o
  tipo não declara `serverId`.
- **Declare `serverId` só no tipo que cria o registro.** Em um tipo que também altera
  registros existentes, o motor não sabe que o ID citado já é o do servidor, e descartar
  uma alteração faria falhar os comandos que esperavam por ela.

#### Edição

`edit(id, payload)` troca o payload inteiro de um comando que ainda está na fila
e resolve com o comando atualizado:

```ts
const [create] = engine.commandsOf({ entity: 'inspection', id: '42' });
const payload = create.payload as CreateInspectionPayload;
await engine.edit(create.id, { ...payload, siteId: '9' });
```

- O comando mantém a posição, o assunto e a faixa. Volta a pendente, sem erro e
  sem prazo de backoff, e o evento `edited` traz o resultado. Quem aguarda
  `send()` continua aguardando.
- O ID identifica um conteúdo. Um comando nunca enviado (`attempts: 0`) mantém o
  seu. Depois de qualquer tentativa, a edição gera um **ID novo** e zera
  `attempts`, para o servidor não confundir o conteúdo novo com uma repetição do
  anterior. O comando guarda o ID antigo em `supersedes`, e `edited` o traz em
  `previousId`.
- Se a tela guarda o ID de um comando, troque-o pelo do retorno de `edit()` ou do
  evento `edited`, ou procure pelo assunto. O ID antigo deixa de existir na fila.
- Um assunto ou uma faixa tirados do `commandId` continuam com o primeiro ID. O
  handler recebe o ID atual.
- A validade passa a contar da edição, porque `createdAt` é renovado. Por isso
  `edit` recupera um comando vencido, ou uma falha que passou da validade, e
  libera a faixa dele. Para confirmar o mesmo conteúdo, passe o payload atual.
- A edição rejeita, sem mudar a fila, quando:
  - o comando já saiu da fila, ou está em envio;
  - ele é de um tipo aposentado;
  - o tipo não está declarado, ou o comando está em outra versão do payload;
  - o payload novo mudaria o assunto ou a faixa. Nesse caso, descarte o comando
    e crie outro;
  - por faixas, o comando passaria a esperar por outro que espera por ele;
  - no FIFO global, ele passaria a depender de um comando que está atrás na fila
    (veja abaixo).
- Um comando antigo que falhou porque `subject` ou `lane` lançou erro pode ser
  corrigido por aqui: o assunto e a faixa vêm do payload novo.

**Dependências ao editar no FIFO global.** `edit` não muda a posição do comando.
Uma vistoria enfileirada com o local X, seguida da criação do local Y, não pode ser
editada para usar Y: ela sairia primeiro, sem Y existir no servidor. O motor recusa a
edição com um erro que cita o comando de trás. Há duas saídas:

- enfileirar a troca como um comando próprio, se a API tiver essa escrita. A ordem fica
  criar a vistoria com X, criar Y, trocar para Y;
- usar `sync.order: 'lanes'`, em que a vistoria espera Y sem segurar as outras faixas.

#### Compactação

Por padrão, cada escrita vira um comando. Um tipo com assunto pode juntar as
escritas repetidas enquanto elas esperam o envio:

```ts
engine.define({
  type: 'inspections.answer',
  subject: ({ uid }) => ({ entity: 'inspection', id: uid }),
  // Junta respostas do mesmo item e mantém as dos outros separadas.
  compact: (previous, next) =>
    previous.itemId === next.itemId ? next : undefined,
  execute: answer,
});
```

- `compact: 'latest'` fica sempre com o payload mais recente do assunto. Use-o
  quando cada escrita leva o registro inteiro.
- A função recebe o payload do comando na fila e o novo. Ela devolve o payload
  final, ou `undefined` para não juntar e seguir para o comando anterior. Ao
  devolver `undefined`, a aplicação aceita que a escrita nova passe à frente
  daquele comando.
- A função é pura e síncrona, de JSON para JSON. Se ela lança erro, ou se o
  resultado muda o assunto ou a faixa, `enqueue` rejeita e a fila não muda.
- O comando que já estava na fila mantém o ID e a posição. A validade passa a
  contar da escrita nova. `enqueue` resolve com ele, e o evento `compacted` o
  traz.
- A busca vai do fim para o começo da faixa. Ela para, e a escrita ganha um
  comando próprio, ao encontrar um comando de outro tipo ou assunto, já tentado,
  em envio, com falha, vencido, em outra versão do payload ou, no modo por
  faixas, que ainda espera o seu tipo e por isso não tem faixa. O mesmo vale quando
  juntar as escritas faria o comando esperar por outro que espera por ele.
- No FIFO global, a fila inteira é uma faixa. Escritas de outros assuntos no meio
  interrompem a busca, e menos comandos são juntados.
- Todos os `send()` juntados recebem o mesmo resultado ou o mesmo erro.
- `compact` sem `subject` lança erro na declaração.

#### Versão do payload e migração

Quando o formato do payload de um tipo muda, declare a versão atual e a
conversão de cada versão anterior para a seguinte
([ADR-0010](./adr/0010-formato-e-ciclo-de-vida-do-registro.md)):

```ts
engine.define({
  type: 'users.create',
  version: 2,
  migrate: { 1: (old: UserV1): UserV2 => splitName(old) },
  execute: (user: UserV2) => api.createUser(user),
});
```

- `migrate[n]` converte da versão `n` para a `n + 1`. O motor aplica os passos
  em cadeia. Cada passo é puro e síncrono e devolve JSON.
- A migração acontece quando o tipo é declarado, ou na restauração se ele já
  estiver declarado. O motor regrava o comando com o payload novo e a versão
  atual, mantendo ID, sequência, faixa e tentativas, e emite `migrated`. Um
  tipo carregado sob demanda migra quando o seu módulo é aberto.
- Se um passo falta, lança erro, devolve uma Promise ou devolve algo que não é
  JSON, o comando vira falha terminal com `lastError.name` igual a
  `CommandMigrationError` e `kind: 'permanent'`, e o payload antigo fica
  intacto. O evento é `failed`, e quem aguarda recebe o
  `CommandMigrationError`. `retry(id)` roda a migração de novo; `discard(id)`
  remove o comando. A política `onTerminalFailure` não é consultada, porque ela
  decide sobre respostas do servidor.
- Um comando gravado numa versão mais nova que a declarada, como depois de
  voltar a um deploy anterior, aguarda intacto com o motivo `newer-version`.
  Em `missingHandler: 'strict'`, ele faz a restauração rejeitar.
- A chave de idempotência não muda: o servidor recebe o mesmo `commandId` com
  o corpo no formato novo ([receita](./IDEMPOTENCY.md)).

#### Tipos renomeados e aposentados

Um tipo **renomeado** declara os nomes antigos em `replaces`. Ao declarar o
tipo, ou na restauração se ele já estiver declarado, o motor regrava os
comandos dos nomes antigos com o tipo novo e aplica as migrações na mesma
gravação. O evento é `migrated`, com `fromType`. A versão de um comando antigo
continua na cadeia do tipo novo.

```ts
engine.define({
  type: 'users.delete',
  replaces: ['users.remove'],
  execute: (id: string) => api.deleteUser(id),
});
```

- Liste todos os nomes anteriores: `replaces` não segue renomeações em
  cadeia.
- Um tipo declarado com o próprio nome não é substituído. Se dois tipos
  substituem o mesmo nome, vale o primeiro. Nos dois casos há um aviso em
  desenvolvimento.

Um tipo **aposentado** não existe mais no código. Ele é declarado na
configuração do motor, com a ação para os comandos que ainda estão gravados:

```ts
new OfflineEngine({
  storage,
  connectivity,
  retiredTypes: { 'users.archive': 'discard' },
});
```

- Na restauração, `discard` remove o comando e `fail` o mantém como falha
  terminal com `lastError.name` igual a `CommandRetiredError`. Os dois emitem
  `retired` com a ação aplicada. Em `strict`, esses comandos não fazem a
  restauração rejeitar.
- `discard` só remove o comando que é o último da sua faixa (no FIFO global,
  da fila). Com comandos depois dele, ele vira falha, porque descartá-lo
  deixaria sair, por exemplo, a edição de um registro cuja criação foi apagada
  ([ADR-0011](./adr/0011-descarte-de-tipo-aposentado-respeita-a-faixa.md)).
- Uma falha de tipo aposentado segura a sua faixa até ser descartada.
  `retry(id)` rejeita, porque não existe handler para enviá-la.
- `retry(id)` rejeita uma falha de tipo aposentado, e `canRetry(id)` é falso.
- `enqueue` e `send` rejeitam um tipo aposentado, e `define` lança erro se o
  tipo ou um nome em `replaces` estiver aposentado.
- As duas declarações podem sair do código quando nenhum aparelho tiver mais
  comandos antigos.

#### Validade

Desligada por padrão. Configure uma validade global e, se precisar, uma por
tipo, que tem prioridade
([ADR-0010](./adr/0010-formato-e-ciclo-de-vida-do-registro.md#validade)):

```ts
new OfflineEngine({
  storage,
  connectivity,
  expiry: { maxAgeMs: 7 * 24 * 60 * 60 * 1000, action: 'discard' },
});

engine.define({
  type: 'inspections.checkIn',
  expiry: { maxAgeMs: 60 * 60 * 1000, action: 'fail' },
  execute: checkIn,
});
```

- A idade conta a partir de `createdAt`, o relógio do aparelho quando o conteúdo
  foi escrito. Editar o comando renova a idade; reenviar, não.
  Um relógio errado antecipa ou atrasa o vencimento.
- A validade é avaliada na restauração, no começo de cada passagem e no prazo
  do próximo vencimento. Um comando em envio não vence durante o envio, e um
  comando que já falhou por outro motivo não vence.
- `discard` remove o comando vencido só quando ele é o último da sua faixa (no
  FIFO global, da fila) e nenhum outro depende dele. Senão, ele vira falha terminal com
  `lastError.kind` igual a `expired`, qualquer que seja a ação, e a faixa
  espera uma edição ou o descarte.
- O evento é `expired`, com a ação aplicada. Quem aguarda o resultado recebe
  `CommandExpiredError`.
- Um comando vencido só pode ser editado ou descartado: `retry(id)` rejeita, e
  `edit(id, payload)` renova a validade
  ([ADR-0012](./adr/0012-comando-vencido-so-pode-ser-descartado.md) e
  [ADR-0016](./adr/0016-dependencias-e-ids-temporarios.md#edição)).
- Uma falha de outro tipo não vence, mas também não é reenviada depois que a
  idade passa da validade: `canRetry(id)` fica falso e `retry(id)` rejeita.
  Reenviar nunca leva a um descarte silencioso
  ([ADR-0013](./adr/0013-falha-fora-da-validade-nao-reenvia.md)).

#### Dono da fila

Sem a opção `owner`, há uma fila única, como antes. Com ela, a fila pertence a
um usuário por vez, e a aplicação escolhe o que acontece na troca
([ADR-0010](./adr/0010-formato-e-ciclo-de-vida-do-registro.md#dono-da-fila)):

```ts
const engine = new OfflineEngine({
  storage,
  connectivity,
  owner: { onChange: 'keep' }, // ou 'clear', ou (change) => 'keep' | 'clear'
});

await engine.setOwner(user.id); // no login
await engine.setOwner(null); // no logout
```

- `onChange` não tem padrão:
  - `keep`: os comandos do dono anterior ficam no aparelho, numa coleção
    separada, e só saem quando ele voltar. Quem tem acesso às ferramentas do
    navegador ainda consegue lê-los.
  - `clear`: os comandos do dono anterior e os dados de cada
    `owner.stores` são apagados antes de o novo dono começar. Pendências não
    enviadas são perdidas.
  - A função recebe um `OwnerChange` (`{ previous, next, pendingCount }`) e
    pode devolver uma Promise, por exemplo depois de uma confirmação na
    interface, como o modal de troca de técnico da demonstração.
- **Troca** é um `setOwner(id)` com um ID diferente do último dono gravado no
  aparelho. Sair e entrar com o mesmo usuário, mesmo depois de recarregar a
  página, não é troca.
- Sem dono definido, o motor fica inativo: `enqueue` e `send` rejeitam e nada
  é enviado. `getOwner()` devolve `null` (e `undefined` sem a opção).
- `setOwner` para de iniciar envios, espera o envio em curso terminar e então
  troca. Quem ainda aguarda um `send()` do dono que saiu recebe
  `CommandOwnerChangedError`; com `keep`, o comando continua gravado. Os
  comandos do novo dono passam pela mesma preparação da restauração:
  migração, aposentados e validade. Em `missingHandler: 'strict'`, um tipo
  sem handler faz `setOwner` rejeitar depois da troca, com os demais comandos
  já prontos.
- Enquanto a troca não termina, `enqueue` e `send` esperam. Um `onChange` que
  nunca resolve segura as escritas; feche a pergunta da interface sempre com
  uma resposta. Se `onChange` rejeita, a troca não acontece, o dono continua o
  mesmo e o envio é retomado.
- Cada dono tem a sua coleção, `commands:` seguido do ID codificado. A fila, os
  hooks e o DevTools só veem o dono atual. `inspect().owner` informa qual é.
- `clearOwner(id)` apaga os comandos e os IDs do servidor daquele dono e chama `clear(id)` em cada
  `owner.stores`. Com o dono atual, os envios em curso são abandonados: o
  resultado é ignorado quando chegar, mas uma requisição que já chegou ao
  servidor pode ser aplicada lá. Quem aguarda recebe `CommandDiscardedError`,
  e o dono continua o mesmo, com a fila vazia. Confirme com a pessoa antes de
  chamar.
- `OwnerScopedStore` é a porta para dados guardados por dono: uma classe com
  `clear(owner)`. O cache de leitura passa a implementá-la na Fase 8; até lá,
  limpe-o na aplicação na troca. A demonstração chama
  `queryClient.resetQueries()` dentro do `onChange`, menos para a lista de
  técnicos.
- Criptografia dos dados no aparelho está fora do escopo.

#### Relatório da passagem

Uma passagem é uma execução do envio, do início até não restar trabalho
pronto. `sync()` resolve com o relatório dela, e o evento `syncCompleted` o
entrega em toda passagem, inclusive no modo automático, em que ninguém chama
`sync()`:

```ts
const report = await engine.sync();
// {
//   startedAt, finishedAt,
//   completed: ['id-1'],            // aceitos e removidos da fila
//   retryScheduled: ['id-2'],       // nova tentativa agendada
//   failed: { validation: ['id-3'] }, // falhas terminais, por tipo
//   expired: ['id-4'],              // vencidos no início da passagem
// }
```

- O tipo exportado é `SyncReport`.
- Chamadas simultâneas recebem o mesmo relatório.
- Vencimentos fora de uma passagem, pelo prazo do próximo vencimento, não
  entram em relatório: eles aparecem no evento `expired`.
- Mostrar ou não o relatório, e como, é decisão da aplicação.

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
  Cada comando traz `resolveId`, da [conversão de IDs](#conversão-de-ids).
  O consumidor pode enviar `command.id` como chave de idempotência quando
  a API a aceitar.

### `TanStackOfflineAdapter`

`new TanStackOfflineAdapter(engine, { queryClient, confirmation?, onBackgroundSuccess? })`.

Chame `adapter.mutationOptions({ mutationKey, mutationFn, offline?, ...options })`
uma vez ao declarar a operação e passe o retorno para `useMutation`.
O tipo do comando usa os segmentos da chave unidos por pontos. Use
`offline.type` para chaves com objetos, arrays ou colisões de nome. O registro
usa a função declarada, com o `queryClient`, o `meta`, a chave,
`commandId` e [`resolveId`](#conversão-de-ids) no contexto. `offline.subject` registra o assunto e `offline.lane`,
o seletor de faixa. `offline.dependsOn` declara as [dependências](#dependências) e
`offline.serverId`, o [ID do servidor](#id-do-servidor), lido do que `mutationFn` devolve.
`offline.version`, `offline.migrate`, `offline.replaces` e `offline.expiry`
declaram a versão do payload, as migrações, os nomes anteriores e a validade,
como em `engine.define`.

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

## Ferramentas de desenvolvimento

- `engine.inspect()` retorna o modo, a ordem, a conexão real, `paused` e
  a atividade do agendador. Cada entrada de `commands` contém o comando, a
  faixa efetiva, a presença do handler e a decisão de elegibilidade.
  Com a opção `owner`, `owner` traz o dono atual ou `null`.
  `waiting-for-handler` traz `reason` (`missing-type` ou `newer-version`).
  `waiting-for-dependency` traz em `blockerId` o comando que o segura.
  `waiting-for-lane` e `waiting-for-migration` são breves: o tipo acabou de
  ser declarado e o motor ainda atribui a faixa e as dependências ou regrava o
  payload.
  `lane: null` significa fila global em FIFO ou a faixa padrão em modo por
  faixas. `queued` fornece o ID da cabeça e `backoff` fornece o prazo.
  `lanes` resume cada faixa como `{ lane, headId, commandIds, state }`, em
  que `state` é a elegibilidade da cabeça. No FIFO global há uma única faixa.
- `engine.subscribeInspection(listener)` avisa quando a fila, o agendador,
  a conexão real ou a pausa mudam. Leia novamente com `inspect()`;
  a chamada produz uma fotografia nova. A inscrição devolve uma função de
  cancelamento.
- `engine.inspectStorage()` delega a leitura a `queue.inspectStored()`.

### `SyncPauseSource` e `SyncPause`

`SyncPauseSource` é a porta, uma classe abstrata com `getSnapshot()` e
`subscribe(listener)`. `SyncPause`, na entrada `offline/devtools`, é a
implementação em memória. Passe uma instância a `sync.pause` para segurar
novos envios; `setPaused(boolean)` ativa ou encerra a pausa. Envios em curso
terminam normalmente, e as cabeças prontas aparecem com o estado `paused`. Em modo automático,
o fim da pausa reavalia a fila. No modo manual, o envio volta a ficar elegível
e uma passagem explícita pode processá-lo. O monitor real continua sendo
consultado para classificar erros do transporte.

### `OfflineInspector`

`new OfflineInspector(engine, { pause?, staleAfterMs?, minimumDurability? })`
prepara o inspetor. Passe a mesma pausa usada pelo motor. O inspetor é uma
fachada sobre `InspectionHistory`, alimentado pelos eventos emitidos, e
`WarningEvaluator`, que deriva os avisos da inspeção sem regras próprias. A idade padrão
para emitir um aviso é 24 horas. O aviso de durabilidade usa a hierarquia
`memory < session < persistent` quando há um mínimo configurado.

| Método                | Comportamento                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `start()`             | Começa a observar o motor. Chame antes de `engine.restore()` para observar os envios do boot. |
| `getSnapshot()`       | Devolve uma referência estável até nova publicação, com inspeção, histórico e avisos ativos.  |
| `subscribe(listener)` | Observa novas publicações e devolve uma função de cancelamento.                               |
| `readStorage()`       | Lê os registros atuais do adaptador sob demanda.                                              |
| `retry(id)`           | Reabre uma falha terminal e, no modo manual, envia só esse comando com `sync({ target })`.    |
| `sync()`              | Pede uma passagem, como o `sync()` da aplicação.                                              |
| `discard(id)`         | Delega o descarte durável ao motor, que protege envios em curso.                              |
| `setPaused(boolean)`  | Controla a pausa quando configurada.                                                          |
| `dispose()`           | Encerra a coleta e libera as assinaturas e o temporizador de avisos.                          |

### `OfflineDevTools`

Monte `<OfflineDevTools inspector={inspector} position? offset? />` em
desenvolvimento pela entrada `offline/devtools/react`. `position` escolhe o
canto do gatilho (`bottom-right` por padrão, `bottom-left`, `top-right` ou
`top-left`) e `offset` a distância das bordas em pixels (16). O painel traz o
próprio estilo (ver [ADR-0008](./adr/0008-estilo-do-devtools-com-tailwind-isolado.md)).

- **Fila:** visão por faixas, da mais grave para a mais saudável, com a trilha
  de envio de cada uma (cabeça, dois seguintes, `⋯ N` e o último). `⋯ N` abre
  a lista de comandos filtrada por aquela faixa. No FIFO global há uma única
  faixa. O detalhe explica por que o comando ainda não saiu, mostra o assunto e
  os registros de que ele depende, cita o registro cujo ID não vai chegar e
  oferece copiar ID e payload, reenviar e descartar com confirmação. O painel
  não edita comandos.
- **Avisos:** faixas bloqueadas, handlers ausentes, comandos antigos e
  durabilidade abaixo do mínimo, cada um com como resolver.
- **Histórico:** transições da sessão, da mais recente para a mais antiga,
  inclusive escritas compactadas e edições. Uma edição que troca o ID mostra o
  ID anterior. O ID que o servidor deu a um registro aparece ao lado do temporário
  (`tmp-1 → 42`), sem comando: a entrada tem `action: 'server-id-assigned'`.
- **Armazenamento:** leitura da coleção e comparação com a fila em memória.

Com o painel a partir de 760 px, lista e detalhe ficam lado a lado. Abaixo
disso o detalhe abre por cima da lista com **Voltar**, e abaixo de 480 px o
painel ocupa a tela inteira, com a barra de ações fixa.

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
queryMeta: OfflineQueryMeta & { dependsOn?: Entity[] };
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
