# Registro de decisões (ADRs)

Uma ADR (_Architecture Decision Record_) registra uma decisão de arquitetura:
o contexto, a escolha, as alternativas descartadas e as consequências. Ela
explica **por que** o código é como é, o que o código sozinho não conta.

## Índice

| Nº                                                             | Título                                                           | Status |
| -------------------------------------------------------------- | ---------------------------------------------------------------- | ------ |
| [0001](./0001-fila-propria-de-comandos.md)                     | Fila própria de comandos serializáveis                           | Aceita |
| [0002](./0002-componentes-em-classes.md)                       | Componentes em classes com responsabilidade única                | Aceita |
| [0003](./0003-nucleo-sem-dependencias.md)                      | Núcleo sem dependências; integrações como adaptadores            | Aceita |
| [0004](./0004-comandos-sem-handler.md)                         | Comandos sem handler: espera, modo estrito e registro antecipado | Aceita |
| [0005](./0005-confirmacao-e-fifo.md)                           | Confirmação da escrita e ordem de envio na Fase 2                | Aceita |
| [0006](./0006-sincronizacao-por-faixas.md)                     | Sincronização com FIFO global ou por faixa                       | Aceita |
| [0007](./0007-inspecao-do-motor.md)                            | Inspeção do motor e DevTools                                     | Aceita |
| [0008](./0008-estilo-do-devtools-com-tailwind-isolado.md)      | Estilo do DevTools com Tailwind isolado                          | Aceita |
| [0009](./0009-toda-escrita-passa-pela-fila.md)                 | Toda escrita passa pela fila                                     | Aceita |
| [0010](./0010-formato-e-ciclo-de-vida-do-registro.md)          | Formato e ciclo de vida do registro                              | Aceita |
| [0011](./0011-descarte-de-tipo-aposentado-respeita-a-faixa.md) | Descarte de tipo aposentado respeita a faixa                     | Aceita |
| [0012](./0012-comando-vencido-so-pode-ser-descartado.md)       | Comando vencido só pode ser descartado                           | Aceita |
| [0013](./0013-falha-fora-da-validade-nao-reenvia.md)           | Falha fora da validade não é reenviada                           | Aceita |
| [0014](./0014-componentes-do-painel-com-controller.md)         | Componentes do painel com controller e apresentação              | Aceita |
| [0015](./0015-assunto-edicao-e-compactacao.md)                 | Assunto, edição e compactação de comandos                        | Aceita |
| [0016](./0016-dependencias-e-ids-temporarios.md)               | Dependências e IDs temporários                                   | Aceita |

## Quando escrever uma ADR

- Ao escolher entre alternativas com custos diferentes;
- ao mudar um princípio de [PRINCIPLES.md](../PRINCIPLES.md) ou de
  [ARCHITECTURE.md](../ARCHITECTURE.md);
- ao adicionar uma dependência externa ou um novo contrato público.

Correções e detalhes de implementação não precisam de ADR.

## Status

- **Proposta:** em discussão; o código ainda não segue a decisão;
- **Aceita:** vale para o código novo;
- **Substituída:** trocada por outra ADR, indicada no topo;
- **Descartada:** avaliada e recusada, mantida para histórico.

Uma ADR aceita não é editada para mudar a decisão: escreva uma nova que a
substitua.

## Modelo

Copie para `NNNN-titulo-curto.md`, com o próximo número livre:

```markdown
# NNNN — Título

- **Status:** Proposta
- **Data:** AAAA-MM-DD

## Contexto

Qual problema existe e quais forças estão em jogo.

## Decisão

O que foi decidido, de forma direta.

## Alternativas consideradas

Cada alternativa, com o motivo de não ter sido escolhida.

## Consequências

O que fica melhor, o que fica pior e o que passa a ser obrigatório.
```
