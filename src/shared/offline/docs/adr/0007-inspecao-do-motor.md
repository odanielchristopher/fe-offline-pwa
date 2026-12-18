# 0007 — Inspeção do motor e DevTools

- **Status:** Aceita
- **Data:** 2026-12-17

## Contexto

Uma fila pendente pode ter várias causas, como falta de conexão, espera pelo
próximo retry ou bloqueio pela cabeça da faixa. A inspeção precisa explicar o
mesmo comportamento que o agendador aplica, inclusive no modo FIFO global.

## Decisão

O motor expõe sua fila avaliada pelo próprio agendador e uma leitura da coleção
persistida feita em série com as operações da fila. O consumidor pode injetar
uma pausa (`SyncPauseSource`) que segura novos envios do motor sem alterar o
monitor real, o TanStack Query ou a fila v1. O motor emite as transições que
a inspeção precisa (`dispatched`, `reopened`); o inspetor não as deduz.

A entrada pública optativa `offline/devtools` oferece um inspetor headless.
A entrada `offline/devtools/react` oferece o painel React. O inspetor retém até 200 eventos de metadados em memória e publica
avisos ativos. O painel mostra o payload no detalhe do comando, nunca no
histórico nem na tabela do armazenamento, e usa as operações do motor para
reenviar e descartar. A PWA instancia o inspetor antes da restauração,
carrega o painel sob demanda e condiciona ambos à compilação de desenvolvimento.

## Alternativas consideradas

- Recalcular as regras no painel criaria uma segunda implementação do FIFO
  e do backoff.
- Pausar pelo monitor global também pararia fluxos fora do motor de comandos.
- Deduzir envios e reaberturas comparando snapshots da fila duplicaria regras
  do motor e quebraria com envios em lote.
- Persistir o histórico prolongaria a retenção de dados de depuração e
  acrescentaria gravações ao fluxo normal.

## Consequências

O diagnóstico usa as mesmas regras que controlam o envio. Um transporte que
já começou pode terminar durante a pausa. O histórico fica disponível
durante a sessão do inspetor. A leitura do armazenamento representa a
coleção de comandos no momento da consulta.
