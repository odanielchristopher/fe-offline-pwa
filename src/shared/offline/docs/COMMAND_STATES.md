# Estados do comando

Cada comando guarda um tipo estável, um payload JSON e uma sequência. A fila
ordena os comandos pela sequência, inclusive após recarregar a página.

| Estado                 | Onde aparece     | O que pode acontecer                                                                                                            |
| ---------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Pendente (`pending`)   | Armazenamento    | É criado após gravar o comando e pode iniciar o envio quando houver conexão, handler e vez na fila.                             |
| Aguardando handler     | Inspeção da fila | Um comando pendente fica bloqueado até seu tipo ser registrado.                                                                 |
| Enviando (`sendingId`) | Memória          | Identifica a chamada ao servidor em curso. Ao recarregar a página, vale o estado persistido.                                    |
| Falhou (`failed`)      | Armazenamento    | Uma falha definitiva bloqueia o envio até o consumidor chamar `retry(id)` ou `discard(id)`.                                     |
| Removido               | Eventos          | Um comando sai do armazenamento por confirmação, descarte ou rejeição definitiva da primeira tentativa com chamador aguardando. |

Uma falha de rede soma uma tentativa, registra `lastError` e conserva
`pending`. Ao confirmar no servidor, o motor remove o registro antes de
resolver o chamador. Quando o registro falha na primeira tentativa e há um
chamador aguardando a API, o motor remove o comando e devolve o erro ao
chamador. Nas outras falhas definitivas, grava `failed`.

A remoção e a atualização só aparecem no snapshot depois que a operação de
armazenamento termina. O snapshot tem referência estável entre mudanças.
