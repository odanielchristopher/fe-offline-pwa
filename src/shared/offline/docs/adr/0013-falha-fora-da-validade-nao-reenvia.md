# 0013 — Falha fora da validade não é reenviada

- **Status:** Aceita
- **Data:** 2026-12-23
- **Complementa:** a [ADR-0012](./0012-comando-vencido-so-pode-ser-descartado.md),
  que continua valendo.
- **Alterada por:** [ADR-0016](./0016-dependencias-e-ids-temporarios.md),
  que permite editar uma falha fora da validade.

## Contexto

A ADR-0012 diz que comandos que já falharam por outro motivo não expiram: eles
esperam uma decisão de quem usa o aplicativo. A revisão da Fase 5 mostrou o que
acontece quando essa decisão chega tarde.

Com validade de sete dias, um comando falha por validação no primeiro dia. No
décimo dia, a pessoa corrige a causa e pede para reenviar. `retry(id)` volta o
comando a pendente com o `createdAt` original, e a avaliação seguinte o vence
na hora. Com a ação `discard`, ele some da fila sem aviso; com `fail`, vira uma
falha `expired`, que só pode ser descartada.

## Decisão

Uma falha cuja idade já passou da validade não é reenviada.

- `engine.canRetry(id)` é falso quando a idade do comando, contada de
  `createdAt`, já alcançou o `maxAgeMs` que vale para o tipo.
- `retry(id)` rejeita esse comando, com uma mensagem que pede o descarte.
- A falha original continua no comando, com o seu tipo. A interface mostra só a
  ação de descartar, como para um comando vencido.

## Alternativas consideradas

**Reenviar renova o prazo.** O reenvio gravaria um novo marco, e a idade
passaria a contar dele. Respeita a decisão da pessoa, mas acrescenta um campo
ao registro e muda o significado da validade, que deixa de ser a idade desde a
gravação.

**Comando reenviado não vence mais.** Simples, mas um comando reenviado
poderia ficar parado na fila sem limite, o que a validade existe para evitar.

## Consequências

- Reenviar nunca leva a um descarte silencioso.
- O registro gravado não muda.
- Quem quiser enviar o conteúdo de uma falha fora da validade cria um comando
  novo, com uma idade nova, como na ADR-0012.
- Sem validade configurada, nada muda: toda falha que não seja de tipo
  aposentado nem vencida continua reenviável.
