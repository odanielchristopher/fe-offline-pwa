# Idempotência no servidor

O motor entrega cada comando **pelo menos uma vez**
([limitações](./LIMITATIONS.md#entrega-pelo-menos-uma-vez)). Este documento
explica por que isso pode duplicar uma escrita e como o servidor evita a
duplicação usando o ID que o pacote já fornece.

## O problema

1. O motor envia "criar usuário Ana".
2. O servidor grava a Ana.
3. A conexão cai antes de a resposta chegar ao aparelho.
4. Para o motor, o envio falhou por rede; ele tenta de novo.
5. Sem proteção, o servidor grava uma segunda Ana.

O aparelho não tem como saber se o passo 2 aconteceu. Só o servidor sabe, e
por isso a proteção fica nele. Como toda escrita passa pela fila
([ADR-0009](./adr/0009-toda-escrita-passa-pela-fila.md)), isso vale também
para escritas feitas online.

## O lado do cliente

Cada comando tem um `id` persistido, igual em todas as tentativas do mesmo
conteúdo. O handler
o recebe no contexto e o envia como chave de idempotência:

```ts
tanStackOfflineAdapter.mutationOptions({
  mutationKey: ['users', 'create'],
  mutationFn: async (payload: UserPayload, { commandId }) => {
    const response = await httpClient.post('/users', payload, {
      headers: { 'Idempotency-Key': commandId },
    });
    return response.data;
  },
});
```

O ID precisa ser único entre todos os aparelhos. O padrão é
`crypto.randomUUID()` e, sem ele (por exemplo, fora de um contexto seguro), um
UUID v4 gerado com `crypto.getRandomValues()`. Sem nenhum dos dois, o motor
recusa a construção e pede `generateId`, um gerador próprio de UUID.

## O lado do servidor

Para cada requisição com a chave:

1. **Procure a chave**, no escopo do usuário autenticado e da operação.
2. **Se já existe um resultado guardado**, devolva o mesmo status e o mesmo
   corpo, sem executar nada.
3. **Se a chave está em processamento** (outra tentativa ainda em curso),
   responda `409` com um corpo que o cliente classifique como falha
   transitória; o motor tenta de novo com backoff.
4. **Se a chave é nova**, registre-a como "em processamento" com uma restrição
   de unicidade, para que duas tentativas simultâneas não passem as duas.
   Execute a escrita e, se ela teve sucesso, guarde o status e o corpo da
   resposta **na mesma transação** da escrita. Se não teve, esqueça a chave.

Esboço, independente de framework:

```ts
async function handleIdempotent(key, scope, execute) {
  const stored = await keys.find(scope, key);
  if (stored?.state === 'done') return stored.response;
  if (stored?.state === 'running') return conflict('in-progress');

  return transaction(async (tx) => {
    await keys.insertRunning(tx, scope, key); // unique (scope, key)
    const response = await execute(tx);
    if (isSuccess(response)) await keys.markDone(tx, scope, key, response);
    else await keys.remove(tx, scope, key);
    return response;
  });
}
```

### Regras que costumam ser esquecidas

- **Guarde só os resultados de sucesso.** Uma recusa, como um erro de validação,
  ou um erro temporário não aplicou nada. Um novo envio com a mesma chave deve
  ser avaliado outra vez, porque a causa pode ter sido resolvida no servidor.
  Para isso valer, uma recusa não pode deixar efeito: desfaça na transação o
  que a escrita já tiver feito.
- **A chave manda, não o corpo.** Um comando pode chegar com a mesma chave e
  um corpo em outro formato quando foi migrado entre versões do app depois de
  uma tentativa ([ADR-0010](./adr/0010-formato-e-ciclo-de-vida-do-registro.md)).
  É a mesma operação: devolva o resultado guardado. Comparar o corpo só serve
  como diagnóstico, nunca como motivo de recusa. Uma edição feita pelo usuário
  depois de uma tentativa recebe um ID novo
  ([edição](./API.md#edição)), então não cai aqui.
- **Guarde a chave por mais tempo do que um comando pode viver** na fila.
  Com uma validade de comandos configurada (Fase 5), use pelo menos esse prazo.
- **Efeitos fora do banco**, como e-mails e chamadas a outros serviços, não
  são desfeitos pela transação. Dispare-os depois do commit, a partir do
  resultado guardado.
- **Em lote**, cada item carrega a sua chave e o seu resultado é guardado
  separadamente. Repetir o lote repete só os itens sem resultado.

## Criação editada depois de uma resposta perdida

A chave não evita a duplicação neste caso:

1. O servidor grava a Ana, e a resposta se perde.
2. A pessoa corrige o nome antes do reenvio, e a aplicação edita o comando.
3. O comando recebe um ID novo, porque o conteúdo mudou.
4. O servidor não conhece a chave nova e grava um segundo registro.

Sem o ID novo, o servidor devolveria o resultado antigo e a correção se perderia
sem aviso. A biblioteca não sabe quais tipos criam registros e não bloqueia a
edição. A aplicação tem duas saídas:

- **Reenviar antes de alterar.** Se o comando já teve tentativa
  (`attempts > 0`), envie-o como está. Com a mesma chave, o servidor devolve o
  registro sem duplicar, e a correção segue como uma edição dele.
- **Gerar o ID do registro no aparelho**, se a API aceitar. O ID vai no payload e
  continua o mesmo na edição do comando. O servidor precisa de uma restrição de
  unicidade sobre ele e deve tratar a segunda criação como atualização, ou
  recusá-la para a aplicação decidir.

## Demonstração

A PWA de demonstração aplica esta receita. O json-server não aceita
middlewares, então `pnpm start:api` sobe `server/api.ts`: um proxy pequeno, sem
dependências, que escuta na porta 3001 e inicia o json-server numa porta
interna livre.

- **Cliente:** as mutations de Usuários enviam `Idempotency-Key` com o
  `commandId`. A aplicação classifica o `409` de chave em andamento
  (`{ "error": "idempotency-key-in-progress" }`) como falha transitória; os
  demais `409` continuam como conflito.
- **Servidor:** o escopo é o método e o caminho, porque a demonstração não tem
  autenticação. Um resultado repetido volta com o cabeçalho
  `Idempotent-Replayed: true`. Só respostas 2xx são guardadas.
- **Teste:** `server/idempotency-store.test.ts` cobre o que é guardado.
  `tests/browser/offline-users-idempotency.spec.ts` deixa o servidor
  gravar o usuário e derruba a resposta antes de ela chegar à aplicação. A
  nova tentativa leva a mesma chave, recebe o resultado repetido, e a API
  termina com um único registro.

Limites da demonstração, que um servidor real não deve copiar:

- as chaves ficam em memória e se perdem quando a API reinicia;
- a gravação e o resultado guardado não estão na mesma transação;
- não há prazo de retenção da chave.
