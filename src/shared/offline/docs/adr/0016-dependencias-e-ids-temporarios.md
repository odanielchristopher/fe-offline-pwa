# 0016 — Dependências e IDs temporários

- **Status:** Aceita
- **Data:** 2026-12-31
- **Altera:** a [ADR-0012](./0012-comando-vencido-so-pode-ser-descartado.md) e a
  [ADR-0013](./0013-falha-fora-da-validade-nao-reenvia.md), na edição de um
  comando fora da validade. O reenvio continua recusado.

## Contexto

Sem conexão, uma pessoa cadastra um local, abre uma vistoria nele e responde um
item:

| Comando               | Conteúdo                     | Faixa        |
| --------------------- | ---------------------------- | ------------ |
| **A.** criar local    | `id: tmp-1`, nome            | local tmp-1  |
| **B.** criar vistoria | `uid: v-9` e `siteId: tmp-1` | vistoria v-9 |
| **C.** responder item | `uid: v-9`, resposta do item | vistoria v-9 |

`tmp-1` é um **ID temporário**: o aparelho o gerou porque só o servidor cria o
definitivo, por exemplo `42`. Há três problemas:

- **ordem:** A e B estão em faixas diferentes, e B pode sair antes de A;
- **referência:** B cita `tmp-1`, que o servidor não conhece;
- **identidade:** depois do envio de A, a leitura traz `42`. Uma edição feita
  como `tmp-1` e outra como `42` ficam em faixas diferentes, e a mais antiga
  pode sobrescrever a mais nova.

O armazenamento não tem transação entre registros, e a biblioteca não sabe em
que campo de um payload há um ID nem quais comandos criam registros.

## Decisão

### Dependência

O tipo declara de quais registros o comando depende:

```ts
offline: {
  type: 'inspections.create',
  subject: ({ uid }) => ({ entity: 'inspection', id: uid }),
  dependsOn: ({ siteId }) => [{ entity: 'site', id: siteId }],
}
```

- O comando espera as escritas daquele registro que estavam na fila quando o seu
  conteúdo foi gravado. É liberado quando elas saem da fila ou, antes disso,
  quando o ID do servidor daquele registro é conhecido.
- Escritas feitas depois não o seguram. Sem esse limite, uma edição nova do
  local voltaria a prender uma vistoria já liberada.
- Uma escrita com falha continua na fila, e o comando continua esperando. A
  inspeção mostra `waiting-for-dependency` e o comando que o segura.
- A dependência é gravada no comando, com a última sequência da fila naquele
  momento. Um registro sem ela a recebe quando o tipo é declarado.
- O próprio assunto é ignorado, porque a sua ordem é a da faixa.
- No FIFO global, a ordem da fila já garante a dependência, e nada espera.

### ID do servidor

O tipo cuja resposta traz o ID do registro declara onde ele está:

```ts
offline: {
  type: 'sites.create',
  subject: ({ id }) => ({ entity: 'site', id }),
  serverId: (site) => site.id,
}
```

- Ao concluir o comando, o motor grava a correspondência entre o ID do assunto e
  o do servidor, e só então remove o comando. Se a página fechar entre as duas
  gravações, o comando é reenviado com o mesmo `commandId`.
- `serverId` é declarado só no tipo que cria o registro. Em um tipo que também altera
  registros existentes, o motor não sabe que o ID já é o do servidor, e descartar
  uma alteração faria falhar os comandos que esperavam por ela.
- `serverId` é opcional e exige `subject`. O ID é um texto; uma API com IDs
  numéricos converte o valor.
- Se a API aceita o ID do aparelho, a função devolve esse mesmo ID, e os
  dependentes são liberados na primeira resposta. Sem a declaração, eles esperam
  todas as escritas gravadas antes deles.
- Se já há outro ID do servidor para o registro, fica o primeiro, com um aviso em
  desenvolvimento.
- Se a função lança erro ou não devolve um ID, o comando conclui, porque o
  servidor o aplicou. O motor avisa em desenvolvimento, e os dependentes seguem a
  regra do ID que nunca chega, descrita adiante.

### Conversão no envio

O payload gravado nunca é reescrito. O handler converte os IDs ao falar com o
servidor:

```ts
mutationFn: (payload, { resolveId }) =>
  http.post('/inspections', {
    ...payload,
    siteId: resolveId('site', payload.siteId),
  }),
```

- Um ID sem correspondência volta igual.
- **Erro claro:** durante o envio, se ainda há na fila um comando que trará o ID,
  `resolveId` lança um erro em vez de devolver o temporário. A mensagem cita o
  comando, o registro e a declaração `dependsOn` que falta.
- **Aviso em desenvolvimento:** se o assunto ou a dependência de um comando tem
  outro ID no servidor e o handler não chamou `resolveId` para ele, o aviso cita
  o tipo, o registro e como corrigir.
- Um transporte em lote recebe a mesma função em cada item.

### Um registro com dois IDs

Conhecida a correspondência, `tmp-1` e `42` são o mesmo registro:

- um comando novo escrito como `42` recebe o assunto e a faixa de `tmp-1`. O
  payload não muda;
- um comando gravado como `42` antes de a correspondência ser conhecida passa para
  o assunto e a faixa de `tmp-1` nesse momento, sem mudar o payload nem a posição.
  Acontece quando a resposta da criação se perde, a leitura mostra `42` e a pessoa
  o edita antes do reenvio. Sem isso, essa edição e uma mais nova ficariam em
  faixas diferentes, e a antiga poderia sobrescrever a nova. Uma interrupção no
  meio é concluída na próxima restauração;
- `commandsOf`, `discardSubject` e `dependsOn` aceitam qualquer um dos dois;
- `filterBySubject` compara o que está gravado e não conhece a correspondência.
  Quem usa IDs temporários consulta por `commandsOf`;
- uma `lane` declarada pela aplicação não é alterada.

### Uso fora do envio

- `engine.resolveId(entity, id)` devolve o ID do servidor, ou o próprio ID se ele
  ainda não é conhecido. Não lança erro, porque a tela precisa continuar
  funcionando.
- O evento `serverIdAssigned` traz `entity`, `localId` e `serverId` quando os dois
  IDs são diferentes. É emitido antes de `completed`.
- `engine.on(type, listener)` observa um só tipo de evento e devolve a função que
  cancela a inscrição. `subscribe` continua disponível para todos os eventos.

```ts
const stop = offlineEngine.on('serverIdAssigned', ({ localId, serverId }) => {
  if (localId === id) navigate(`/locais/${serverId}`, { replace: true });
});
```

Um link com ID temporário só funciona no aparelho que o criou. Trocar a URL e
decidir quando oferecer o compartilhamento cabem à aplicação.

### Duração da correspondência

A correspondência não tem prazo, porque uma tela aberta pode usar o ID temporário
muito depois do envio. É separada por dono, e `clearOwner` a apaga.

### Quando o ID nunca chega

Descartar o comando que traria o ID deixa os outros comandos daquele registro, e
os que dependem dele, sem como ser enviados.

- Eles viram falha terminal com o tipo `dependency` e o registro que falta. São
  marcados antes da remoção, para uma interrupção não os liberar.
- `retry` os recusa enquanto o ID não for conhecido.
- `edit` os aceita se o conteúdo novo não cita mais o registro que falta, como ao
  escolher outro local.
- Sem `serverId` declarado, o motor não sabe que um ID se perdeu. Os comandos
  seguem, e a resposta do servidor decide.

Um comando vencido ou de tipo aposentado que tem dependentes vira falha, mesmo
com a ação `discard`, como já acontece quando há comandos depois dele na faixa.

### Edição

- **Fora da validade:** `edit` passa a aceitar um comando vencido e uma falha cuja
  idade passou da validade. Editar renova a idade
  ([ADR-0015](./0015-assunto-edicao-e-compactacao.md#validade)), então o motivo
  da recusa não existe nesse caso. Os dependentes voltam a andar, desde que não
  tenham vencido também.
- **Dependências:** editar recalcula as dependências. Por faixas, o comando pode
  passar a depender de outro que entrou depois dele, sem mudar de posição.
- **Recusas:** a edição é rejeitada, sem mudar a fila, quando criaria uma espera
  em círculo ou, no FIFO global, quando o comando passaria a depender de outro que
  está atrás dele. A alternativa no FIFO é um comando próprio para a troca, que
  entra no fim da fila. A documentação descreve esse caso.
- **Compactação:** recalcula as dependências da mesma forma. Se a junção criaria
  uma espera em círculo, a escrita nova fica em um comando próprio.

### Demonstração

Vistorias passa a cadastrar um local sem conexão e a abrir uma vistoria nele. O
json-server gera o ID do local, e a tela usa `engine.resolveId` para achar o nome.

## Alternativas consideradas

**Reescrever os comandos da fila com o ID do servidor.** Era a ideia inicial do
roadmap. Exige saber onde está o ID em cada payload, pode parar no meio e não
alcança uma tela que ainda guarda o temporário. O aplicativo móvel do Trello
[abandonou essa troca](https://www.atlassian.com/blog/how-we-build/sync-two-id-problem)
e passou a converter os IDs na comunicação com o servidor.

**Depender de um comando, pelo ID dele.** É o que fazem outras filas. Aqui a tela
teria de guardar o ID do comando, que muda em uma edição.

**Declarar quais tipos criam registros.** Leva para a biblioteca um conceito do
domínio. `serverId` descreve só a resposta.

**Descartar os dependentes em cascata.** Apagaria trabalho sem uma decisão da
pessoa.

**Mover o comando editado para o fim da fila.** Uma vistoria movida ficaria depois
das próprias respostas.

**Converter os IDs automaticamente.** Exigiria procurar IDs dentro do payload ou
interceptar o cliente HTTP.

**Um prazo para a correspondência.** A biblioteca não sabe quais telas ainda usam
o ID temporário, e o custo é um registro pequeno por item.

## Consequências

- O comando gravado ganha um campo opcional com as dependências, e `FailureKind`
  ganha `dependency`. Registros antigos continuam válidos.
- Uma edição pendente de um local que já existe também segura a vistoria gravada
  depois dela. Se for recusada, a vistoria espera uma decisão, com o motivo
  visível.
- Uma API que gera o ID, com `serverId` esquecido, recebe o ID temporário. O motor
  não o distingue de um ID real e não consegue avisar.
- A correspondência só existe depois da resposta. Se ela se perder e a pessoa
  editar o registro pela lista, já como `42`, essa edição fica em outra faixa.
- Sem a opção `owner`, a correspondência fica no aparelho até a aplicação limpar o
  armazenamento.
- A receita mínima não muda: `dependsOn`, `serverId` e `resolveId` são opcionais.
- O DevTools mostra a espera, o registro que falta e o evento novo.
