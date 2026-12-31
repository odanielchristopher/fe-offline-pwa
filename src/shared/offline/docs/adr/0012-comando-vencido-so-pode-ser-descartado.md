# 0012 — Comando vencido só pode ser descartado

- **Status:** Aceita
- **Data:** 2026-12-23
- **Altera:** a parte "Validade" da
  [ADR-0010](./0010-formato-e-ciclo-de-vida-do-registro.md#validade). O
  restante da ADR-0010 continua valendo.
- **Complementada por:** [ADR-0013](./0013-falha-fora-da-validade-nao-reenvia.md),
  que impede o reenvio de uma falha cuja idade já passou da validade.
- **Alterada por:** [ADR-0016](./0016-dependencias-e-ids-temporarios.md),
  que permite editar um comando vencido.

## Contexto

A ADR-0010 define que um comando vencido com comandos depois dele na mesma
faixa vira falha terminal, e que a faixa espera uma decisão: reenviar ou
descartar.

A idade conta a partir de `createdAt`, que não muda. Um comando vencido que é
reenviado volta a pendente já vencido e expira de novo antes da passagem
seguinte. Reenviar só seria possível guardando no registro que a validade foi
dispensada, um campo a mais no formato gravado.

## Decisão

Um comando que falhou por validade só pode ser descartado.

- `retry(id)` rejeita um comando com `lastError.kind` igual a `expired`.
- `engine.canRetry(id)` informa se o reenvio é aceito. Ele é falso para
  comandos vencidos e para comandos de tipos aposentados, e a interface o usa
  para decidir se mostra a ação de reenviar.
- Comandos que já falharam por outro motivo não expiram: eles já esperam uma
  decisão de quem usa o aplicativo.

## Alternativas consideradas

**Dispensar a validade ao reenviar, gravando a dispensa no comando.** Mantém o
reenvio, mas acrescenta ao registro um campo que só serve a esse caso.

**Dispensar a validade só em memória.** Não muda o registro, mas o comando volta
a vencer se a página recarregar antes do envio.

## Consequências

- O registro gravado não ganha campos além de `version`.
- Quem quiser enviar o conteúdo de um comando vencido cria um comando novo, com
  uma idade nova.
- Validade e tipos aposentados seguem a mesma regra: uma falha que não pode ser
  enviada só sai por descarte.
