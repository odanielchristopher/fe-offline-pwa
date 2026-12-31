# Estados do comando

A fila mantém a ordem de sequência. O FIFO global é o padrão. Com faixas
habilitadas, cada cabeça controla o avanço apenas da sua faixa.

| Estado                 | Onde aparece  | Transição                                                                              |
| ---------------------- | ------------- | -------------------------------------------------------------------------------------- |
| Pendente (`pending`)   | Armazenamento | Entra após a gravação local. Envia quando houver conexão, handler e vez na fila.       |
| Aguardando handler     | Snapshot      | Abre a possibilidade de envio quando o tipo, ou uma versão compatível, for registrado. |
| Aguardando migração    | Inspeção      | Breve: o tipo foi declarado e o motor ainda regrava o comando na versão atual.         |
| Aguardando dependência | Inspeção      | Por faixas: um registro que ele cita ainda tem escritas anteriores na fila.            |
| Em backoff             | Armazenamento | Continua pendente e aguarda o prazo em `nextAttemptAt`.                                |
| Enviando               | Memória       | `sendingIds` marca os comandos do transporte em curso.                                 |
| Falhou (`failed`)      | Armazenamento | A interface pode resolver com `retry(id)` ou `discard(id)`.                            |
| Removido               | Eventos       | Sai por confirmação, descarte ou decisão da política de falhas da aplicação.           |

Aguardando handler tem dois motivos: `missing-type`, quando o tipo não foi
declarado, e `newer-version`, quando o comando foi gravado numa versão do
payload mais nova que a declarada. Ao declarar o tipo, o motor migra os
comandos de versão anterior e os regrava antes de enviá-los. Uma migração que
falha leva o comando a `failed`, sem tentativa de envio. Um tipo que declara
`replaces` também regrava os comandos dos nomes antigos com o seu tipo.

Na restauração, os comandos de tipos aposentados (`retiredTypes`) são
removidos ou vão para `failed`, conforme a ação configurada, antes de qualquer
outra decisão. Um comando com comandos depois dele na mesma faixa, ou de que outro
depende, vai para `failed` mesmo com a ação `discard`.

`edit(id, payload)` troca o conteúdo de um comando pendente ou com falha e o
deixa em `pending`, na mesma posição. Se o comando já teve tentativa, ele recebe
um ID novo e volta a zero tentativas. O motor grava o comando novo, com o ID
antigo em `supersedes`, e depois apaga o antigo. Se a página fechar entre as duas
gravações, a restauração carrega só o novo e apaga o antigo.

Um tipo com `compact` pode juntar uma escrita nova a um comando `pending` que
nunca foi enviado. O comando continua no mesmo estado, com o mesmo ID e a mesma
posição.

Com validade configurada, um comando pendente que passa da idade máxima é
removido, se for o último da sua faixa e nenhum outro depender dele, ou vai para `failed` com o tipo de
falha `expired`. Uma falha de outro tipo não vence, mas a idade dela também pode
passar da validade. Nos dois casos `retry(id)` rejeita: o comando sai por
descarte ou volta a `pending` com `edit(id, payload)`, que renova a validade.

Quando o comando que traria o ID do servidor de um registro sai da fila sem ele, os
outros comandos daquele registro e os que dependem dele vão para `failed` com o tipo de
falha `dependency`. `retry(id)` rejeita enquanto o ID não for conhecido, e
`edit(id, payload)` os devolve a `pending` se o conteúdo novo não cita mais o registro.

Com a opção `owner`, a fila só carrega a coleção do dono atual. Os comandos de
outro dono ficam gravados e não aparecem em nenhum estado até ele voltar. Sem
dono definido, nada é enviado e `enqueue` rejeita.

O motor grava a tentativa em `attempts` antes de chamar o transporte. Se essa
gravação falha, nada é enviado. Um comando com zero tentativas nunca saiu do
aparelho, mesmo que a página tenha fechado no meio de um envio.

Rede e falhas transitórias aumentam o contador do ciclo. Ao esgotar o
orçamento, o comando fica terminal. `retry(id)` abre outro ciclo
conservando o contador total e a identidade da operação.

A aplicação pode reter ou remover falhas terminais. Na demo, uma validação
na primeira tentativa aguardada volta ao formulário e libera a faixa.
Os demais erros terminais ficam disponíveis para resolução na interface.

Em sucesso o motor remove o registro antes de resolver quem aguarda.
As alterações persistidas só são publicadas depois da gravação.
