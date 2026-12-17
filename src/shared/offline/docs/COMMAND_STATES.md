# Estados do comando

A fila mantém a ordem de sequência. O FIFO global é o padrão. Com faixas
habilitadas, cada cabeça controla o avanço apenas da sua faixa.

| Estado               | Onde aparece  | Transição                                                                        |
| -------------------- | ------------- | -------------------------------------------------------------------------------- |
| Pendente (`pending`) | Armazenamento | Entra após a gravação local. Envia quando houver conexão, handler e vez na fila. |
| Aguardando handler   | Snapshot      | Abre a possibilidade de envio quando o tipo for registrado.                      |
| Em backoff           | Armazenamento | Continua pendente e aguarda o prazo em `nextAttemptAt`.                          |
| Enviando             | Memória       | `sendingIds` marca os comandos do transporte em curso.                           |
| Falhou (`failed`)    | Armazenamento | A interface pode resolver com `retry(id)` ou `discard(id)`.                      |
| Removido             | Eventos       | Sai por confirmação, descarte ou decisão da política de falhas da aplicação.     |

Rede e falhas transitórias aumentam o contador do ciclo. Ao esgotar o
orçamento, o comando fica terminal. `retry(id)` abre outro ciclo
conservando o contador total e a identidade da operação.

A aplicação pode reter ou remover falhas terminais. Na demo, uma validação
na primeira tentativa aguardada volta ao formulário e libera a faixa.
Os demais erros terminais ficam disponíveis para resolução na interface.

Em sucesso o motor remove o registro antes de resolver quem aguarda.
As alterações persistidas só são publicadas depois da gravação.
