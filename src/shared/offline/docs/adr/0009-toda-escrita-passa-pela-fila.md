# 0009 — Toda escrita passa pela fila

- **Status:** Aceita
- **Data:** 2026-12-23

## Contexto

Uma operação declarada como offline pode seguir dois caminhos quando há
conexão:

- **fila sempre (outbox):** a escrita é gravada na fila e o motor a envia, com
  ou sem conexão;
- **fila como plano B:** com conexão, a escrita vai direto à API; só entra na
  fila quando a chamada falha por falta de rede.

A [ADR-0005](./0005-confirmacao-e-fifo.md) já fazia toda escrita passar pelo
armazenamento, mas sem registrar a alternativa. Soluções offline construídas
em sistemas reais costumam escolher o plano B, e a pergunta volta sempre que
alguém compara as duas abordagens.

## Decisão

Toda escrita de um tipo declarado passa pela fila e sai pelo motor, mesmo
online. A confirmação `server` continua aguardando a resposta real da API,
então a experiência de um formulário online não muda.

Operações que nunca podem ser enfileiradas, como login e troca de senha, não
são declaradas como tipos offline e não passam pelo motor.

## Alternativas consideradas

**Fila como plano B.** Evita uma gravação no armazenamento por escrita online,
mas:

- cria dois caminhos de envio, com tratamento de erro e eventos diferentes;
- quando a chamada direta falha, não se sabe se o servidor aplicou a escrita,
  e a decisão de enfileirar pode duplicar o efeito;
- uma escrita direta pode passar à frente de uma escrita mais antiga do mesmo
  registro que ainda está na fila, quebrando a ordem que o motor garante;
- o DevTools e os eventos deixam de enxergar parte das escritas.

## Consequências

- Um único caminho, observável e com a ordem garantida pelo motor.
- Cada escrita online custa uma gravação no armazenamento antes do envio.
- No FIFO global, uma cabeça com falha também segura as escritas feitas
  online. As faixas, a política `onTerminalFailure` e os avisos do DevTools
  limitam esse efeito; a documentação deve deixar o custo visível.
- A idempotência no servidor vale para todas as escritas, não só para as
  feitas offline ([receita](../IDEMPOTENCY.md)).
