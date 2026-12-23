# 0011 — Descarte de tipo aposentado respeita a faixa

- **Status:** Aceita
- **Data:** 2026-12-23
- **Altera:** a parte "Removido" da
  [ADR-0010](./0010-formato-e-ciclo-de-vida-do-registro.md#tipos-renomeados-e-removidos).
  O restante da ADR-0010 continua valendo.

## Contexto

A ADR-0010 define que, na restauração, os comandos de um tipo aposentado com a
ação `discard` são descartados. Para a validade, a mesma ADR proibiu o descarte
quando há comandos depois na mesma faixa: descartar um comando que outros
seguem pode enviar, por exemplo, a edição de um registro cuja criação foi
apagada.

O tipo aposentado tem o mesmo risco. Um "criar" de um tipo removido do código,
descartado na restauração, deixaria o "editar" seguinte sair para o servidor.

## Decisão

Um comando de tipo aposentado com a ação `discard` só é removido quando é o
último da sua faixa. Com comandos depois dele na mesma faixa, ele vira falha
terminal com `CommandRetiredError`, como na ação `fail`, e a faixa espera uma
decisão: descartar o comando. No FIFO global, toda a fila é uma faixa.

- A restauração percorre a fila do fim para o começo. Uma sequência de comandos
  aposentados no fim de uma faixa é descartada inteira.
- O evento `retired` informa a ação aplicada, que pode ser `fail` mesmo com
  `discard` configurado.

## Alternativas consideradas

**Manter o descarte incondicional da ADR-0010.** Mais simples, mas repete o
risco que a regra da validade evita, e as duas regras diriam coisas diferentes
sobre o mesmo problema.

**Descartar em cascata os comandos seguintes.** Apaga comandos de tipos que
ainda existem e que não foram aposentados.

## Consequências

- Validade e tipos aposentados seguem a mesma regra de faixa.
- Com `discard`, a aplicação ainda pode ver falhas de tipos aposentados e
  precisa oferecer o descarte, como em qualquer falha terminal.
