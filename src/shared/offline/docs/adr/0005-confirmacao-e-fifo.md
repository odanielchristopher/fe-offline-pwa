# 0005 — Confirmação da escrita e ordem de envio na Fase 2

- **Status:** Aceita
- **Data:** 2026-12-05

## Contexto

Uma aplicação pode aguardar a resposta da API para salvar um formulário ou
aceitar uma intenção de escrita assim que ela for persistida no dispositivo.
Em ambos os casos, é preciso preservar o comando se a conexão cair.
A [ADR-0004](./0004-comandos-sem-handler.md) descreve a ordem por faixa prevista
para quando o motor tiver suporte a faixas.

## Decisão

Toda escrita passa primeiro pelo armazenamento. A confirmação `server`, padrão
do adaptador TanStack, aguarda o resultado ou erro real da API. No modo
`local`, a mutation resolve com o comando persistido. A resposta da API chega
posteriormente em um evento do motor.

Na Fase 2 existe uma única fila FIFO. Um comando sem handler ou com estado
`failed` na cabeça bloqueia todos os seguintes. O modo automático tenta enviar
ao enfileirar, quando um handler pendente é registrado e ao reconectar. O modo
manual pode enviar imediatamente quando o novo comando chegou a uma fila vazia.
O restante segue em ordem quando a aplicação chama `sync()`.

O motor faz uma tentativa por comando por passagem da fila. Uma falha de rede
conserva o comando pendente e encerra a passagem. Uma falha definitiva da
primeira tentativa é devolvida ao chamador que está aguardando e remove o
comando. Nas demais falhas definitivas, o motor persiste a falha para
reenvio ou descarte explícitos.

## Alternativas consideradas

**Confirmar sempre no servidor.** Mantém os formulários familiares, mas impede
a aplicação de aceitar a escrita durante a falta de conexão.

**Confirmar sempre no armazenamento.** Permite avançar offline, mas obriga
todos os consumidores a reinterpretar o sucesso da mutation e tratar respostas
da API fora do fluxo que iniciou a escrita.

## Consequências

- Empresas continua usando a v1 na demonstração. Usuários usa `server` em
  criação e edição e `local` em exclusão.
- O adaptador desativa o retry do TanStack. A Fase 3 introduzirá faixas,
  backoff e estratégias de reenvio.
- A aplicação pode invalidar o cache nas conclusões em segundo plano após
  recarregar a página ou confirmar localmente.
