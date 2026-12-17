# 0006 — Sincronização com FIFO global ou por faixa

- **Status:** Aceita
- **Data:** 2026-12-17

## Contexto

O envio mínimo da Fase 2 bloqueia todas as escritas quando a cabeça da fila
está parada. Aplicações que conhecem a identidade do registro podem permitir
que escritas independentes avancem.

## Decisão

FIFO global é o padrão. No modo por faixas o motor envia a cabeça elegível
mais antiga, com um transporte ativo por vez. O transporte em lote recebe
até uma cabeça de cada faixa e informa um resultado por ID. O ID do comando
permanece estável e pode ser usado com uma API que aceite idempotência.

Falhas de rede e transitórias usam backoff persistido. Falhas terminais
permanecem na fila por padrão. A aplicação pode classificar a falha, escolher
a remoção de um comando terminal e definir como apresentar as ações. Na demo,
uma validação na primeira tentativa aguardada volta ao formulário e libera a
faixa. Os demais erros terminais aparecem na lista de falhas de Usuários.

A sincronização manual respeita os prazos de backoff. O modo automático
também pode retomar na reconexão, por intervalo e ao vencer um prazo.

## Alternativas consideradas

- Paralelismo entre faixas exigiria coordenar várias chamadas simultâneas.
  Uma chamada por vez permite isolar bloqueios com menos estados concorrentes.
- Acoplar os estados à interface da demo impediria consumidores de usar sua
  própria apresentação e suas próprias regras de correção.

## Consequências

Registros da Fase 2 mantêm ID, sequência, payload e status. Definições podem
preencher a faixa que falta. A garantia de deduplicação depende do servidor.
