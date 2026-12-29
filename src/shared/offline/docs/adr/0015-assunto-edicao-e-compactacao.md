# 0015 — Assunto, edição e compactação de comandos

- **Status:** Aceita
- **Data:** 2026-12-29
- **Altera:** a referência da idade na parte "Validade" da
  [ADR-0010](./0010-formato-e-ciclo-de-vida-do-registro.md#validade). O
  restante da ADR-0010 continua valendo.

## Contexto

A fila guarda comandos, mas não sabe a qual registro da aplicação cada um se
refere. Faltam três recursos:

- **consultar por registro:** para saber se uma vistoria tem pendências, a
  aplicação precisa conhecer o payload de cada tipo de comando;
- **corrigir antes do envio:** um dado errado só sai da fila por descarte, e a
  aplicação precisa criar outro comando, no fim da fila;
- **juntar escritas repetidas:** responder dez vezes o mesmo item gera dez
  comandos e dez requisições.

O código atual impõe duas restrições a qualquer solução:

- `attempts` só é gravado depois do resultado. Se a página fecha durante o
  envio, o comando volta com zero tentativas, mesmo que o servidor o tenha
  aplicado;
- cada ID aceita um único chamador de `send()` à espera do resultado.

A biblioteca oferece os recursos e informa o que aconteceu. O fluxo, as
precauções do domínio e o que aparece na tela são decisões da aplicação.

## Decisão

### Assunto

O tipo declara o **assunto**, a entidade que o comando altera:

```ts
offline: {
  type: 'inspections.answer',
  subject: ({ uid }) => ({ entity: 'inspection', id: uid }),
}
```

- A função recebe o payload e o contexto com o `commandId`, como `lane`. Uma
  criação sem ID próprio pode usar o `commandId`.
- Cada comando tem no máximo um assunto. A declaração é opcional.
- O assunto é gravado no comando, no campo `subject`, para a consulta funcionar
  antes de o tipo ser declarado. Registros sem o campo o recebem quando o tipo
  é declarado, depois da migração do payload. Uma migração preserva o assunto
  já gravado, como faz com a faixa.

### Faixa derivada do assunto

- Sem `lane`, a faixa de um tipo com assunto é `entidade:id`, com cada parte
  codificada.
- `lane` continua disponível para quem precisa de outra ordem e tem precedência.
- Um comando que já tem faixa gravada a mantém.
- No FIFO global, o assunto não muda a ordem de envio.

### Consulta e descarte por assunto

- `engine.commandsOf({ entity, id })` lista os comandos de um assunto, na ordem
  da fila. Sem `id`, lista os de todos os assuntos daquela entidade. A mesma
  regra é exportada como função pura, para o seletor de `useCommands`.
- `engine.discardSubject({ entity, id })` descarta os comandos do assunto, menos
  os que estão em envio, e devolve `{ discarded, sending }` com os IDs. Mostrar
  ou tratar o que ficou é decisão da aplicação.
- O descarte vai do fim para o começo. Uma interrupção no meio pode deixar os
  primeiros comandos, nunca uma edição sem a criação que veio antes dela.

### Tentativa contada no envio

O motor grava `attempts + 1` **antes** de chamar o transporte. Se essa gravação
falha, o comando não é enviado. O limite de reenvios continua contado pelas
falhas, em `retryAttempts`.

Com isso, `attempts: 0` passa a significar que o comando nunca saiu. Se houve
tentativa e `lastError` está ausente ou é `network` ou `transient`, o servidor
pode ter aplicado o comando sem o aparelho saber.

### Edição

`engine.edit(id, payload)` troca o payload inteiro de um comando e resolve com o
comando atualizado.

- **Posição e estado:** o comando mantém a sequência, o assunto e a faixa. Volta
  a pendente, sem erro, com um novo ciclo de tentativas e sem prazo de backoff.
- **ID:** o `commandId` identifica um conteúdo. Um comando nunca enviado mantém
  o ID. Depois de qualquer tentativa, a edição gera um ID novo e zera
  `attempts`. Reenviar sem editar mantém o ID, como hoje.
- **Quem espera:** um `send()` à espera do comando passa a esperar pelo ID novo.
- **A edição é rejeitada**, sem mudar a fila, quando:
  - o comando não existe mais ou está em envio;
  - o tipo não está declarado, ou o comando não está na versão declarada;
  - o tipo é aposentado, ou o comando venceu ou passou da validade
    ([ADR-0012](./0012-comando-vencido-so-pode-ser-descartado.md) e
    [ADR-0013](./0013-falha-fora-da-validade-nao-reenvia.md));
  - o payload novo resultaria em outro assunto ou outra faixa.

**Troca de ID.** O motor grava o comando novo com o campo `supersedes`, que
guarda o ID anterior, e depois apaga o antigo. A edição vale a partir da
primeira gravação. Se a página fechar entre as duas, a restauração apaga o
comando cujo ID aparece no `supersedes` de outro.

### Compactação

Por padrão, todos os comandos são mantidos. Um tipo com assunto pode declarar
`compact`:

```ts
// Fica o payload mais recente.
compact: 'latest';

// Ou a aplicação decide: devolve o payload final, ou undefined para não juntar.
compact: (previous, next) =>
  previous.itemId === next.itemId ? next : undefined;
```

- **Momento:** ao enfileirar. O comando existente recebe o payload resultante e
  mantém o ID e a posição, em uma única gravação. `enqueue` resolve com ele.
- **Busca:** do fim para o começo da faixa, enquanto os comandos forem do mesmo
  tipo e assunto. Quando a função devolve `undefined`, a busca continua. Ela
  para, sem juntar, em um comando de outro tipo ou assunto, já tentado, em
  envio, com falha, vencido ou em outra versão do payload.
- **Função:** pura e síncrona, de JSON para JSON. Se ela lança erro, ou se o
  resultado muda o assunto ou a faixa, `enqueue` rejeita e a fila não muda.
- **Independência:** ao devolver `undefined`, a aplicação aceita que o payload
  novo passe à frente daquele comando.
- **Quem espera:** todos os `send()` do comando resultante recebem a mesma
  resposta ou o mesmo erro do servidor.
- `compact` sem `subject` é um erro na declaração.

### Validade

A idade passa a contar da última escrita do **conteúdo**: editar e compactar
renovam `createdAt`. Reenviar não renova, como na ADR-0013.

### Eventos

- `edited`, com o comando e, quando o ID muda, o `previousId`;
- `compacted`, com o comando resultante;
- `discarded`, um por comando, também no descarte por assunto.

### Receita do servidor

A [receita de idempotência](../IDEMPOTENCY.md) e a API de demonstração passam a
guardar só os resultados de **sucesso**. Uma recusa não aplicou nada, então um
novo envio com a mesma chave é avaliado outra vez.

Há um caso que a biblioteca não resolve: a resposta de uma **criação** se perde
e a aplicação edita esse comando. O ID novo pode criar um segundo registro. A
biblioteca não sabe quais tipos criam registros e não bloqueia a edição. A
documentação descreve duas saídas:

- reenviar antes de alterar: com o mesmo ID, o servidor confirma a criação sem
  duplicar, e a correção segue como uma edição do registro;
- gerar o ID do registro no aparelho, se a API aceitar, para o servidor
  reconhecer que ele já existe.

## Alternativas consideradas

**Assunto como texto livre.** Mais curto, mas a troca de IDs temporários da
Fase 7 teria de interpretar a string.

**Assunto no lugar da faixa.** Um conceito a menos, mas impede ordenar juntos
comandos de assuntos diferentes.

**Assunto calculado, sem gravar.** Não muda o registro, mas deixa fora da
consulta os comandos cujo tipo ainda não foi declarado.

**Rejeitar o descarte por assunto quando há um envio em curso.** Protege a
aplicação de um descarte parcial, mas decide o fluxo no lugar dela. O retorno
informa o que ela precisa para decidir.

**Manter o ID em toda edição.** Depois de uma resposta perdida, o servidor
reconheceria a chave e devolveria o resultado antigo. A correção se perderia
sem aviso.

**Uma chave de idempotência separada do `commandId`.** Mantém a referência do
comando e dispensa a segunda gravação. Em troca, cria dois identificadores, e um
handler que enviasse o errado perderia a edição sem aviso.

**Recusar a edição com resultado desconhecido.** Evita a criação duplicada, mas
também impede edições seguras e decide uma precaução que é da aplicação.

**Compactar antes do envio.** Preserva cada passo na fila, mas ela cresce, e
juntar vários registros exige gravações sem transação.

**Compactar só com o último da faixa.** Mais simples, mas não junta as respostas
do item 1 na sequência item 1, item 2, item 1.

**Juntar tipos diferentes, como criar e editar.** Exigiria que a biblioteca
soubesse o que cada tipo faz. A aplicação consegue o mesmo achando a criação
pelo assunto e editando o comando.

**Rejeitar o chamador anterior na compactação.** Mostraria erro numa escrita que
foi incorporada e pode dar certo.

## Consequências

- O registro ganha dois campos opcionais, `subject` e `supersedes`. Registros
  antigos continuam válidos, e as migrações por tipo continuam só para o
  payload.
- Em um registro gravado antes desta decisão, `attempts: 0` ainda pode esconder
  um envio interrompido.
- Cada envio custa uma gravação a mais, inclusive online.
- No modo por faixas, declarar o assunto de um tipo sem `lane` tira os seus
  comandos novos da faixa padrão. Eles deixam de esperar pelos outros tipos.
- No FIFO global, a fila inteira é uma faixa. A busca da compactação para no
  primeiro comando de outro tipo ou assunto e junta menos.
- A busca é linear no tamanho da fila em memória, só roda para tipos com
  `compact` e não lê o armazenamento. O custo será medido com uma fila grande
  antes de se considerar um índice.
- Uma referência a um comando pelo ID pode mudar depois de uma edição. A
  aplicação usa o retorno de `edit()`, o evento `edited` ou o assunto.
- A receita mínima não muda: assunto e compactação são opcionais.
- Usuários e Vistorias trocam `lane` por `subject`. Vistorias consulta as
  pendências por assunto, compacta as respostas por item e permite trocar o
  local de uma vistoria ainda não enviada. A troca de ID fica coberta por
  testes unitários.
- O DevTools mostra o assunto e registra os eventos novos, sem editar comandos.
- Dependências entre assuntos e troca de IDs temporários ficam para a Fase 7.
