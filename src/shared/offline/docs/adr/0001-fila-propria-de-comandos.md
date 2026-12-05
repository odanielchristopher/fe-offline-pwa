# 0001 — Fila própria de comandos serializáveis

- **Status:** Aceita
- **Data:** 2026-12-05

## Contexto

A v1 segue o princípio de [ARCHITECTURE.md](../ARCHITECTURE.md): o TanStack
Query é a fonte de verdade e o pacote não mantém uma fila paralela. As escritas
offline são mutations pausadas, persistidas dentro do snapshot do cache.

Esse princípio manteve o pacote pequeno e foi adequado para o primeiro uso.
Para um motor offline genérico, ele impõe limites que não se resolvem com
configuração:

| Limite                                             | Origem                                                               |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| Cada mudança regrava o snapshot inteiro            | O TanStack persiste o cache todo em um registro                      |
| A função da mutation precisa de um registry        | O snapshot guarda estado e variáveis, mas não o que executar         |
| Sem ordem semântica nem dependência entre escritas | Mutations pausadas são independentes; `scope` só serializa por chave |
| Sem ID temporário para itens criados offline       | Nada reescreve as variáveis de uma mutation depois que outra conclui |
| Itens criados offline não aparecem nas listas      | Não há projeção da fila sobre o cache de leitura                     |
| Erro HTTP e falta de rede têm o mesmo tratamento   | Uma mutation só conhece sucesso, erro ou pausa                       |
| Descartar não encerra um `mutateAsync()` pendente  | A Promise pertence ao `MutationCache`, não ao pacote                 |

Soluções offline em sistemas reais precisam de ordem, dependências, pré-carga e
resolução de falhas. Construí-las sobre mutations pausadas leva a soluções
acopladas ao domínio. Guardar requisições HTTP cruas também não resolve: torna
a fila dependente do cliente HTTP e do formato de cada requisição (ver as
lições em [PRINCIPLES.md](../PRINCIPLES.md#lições-de-soluções-anteriores)).

## Decisão

O pacote passa a ter uma **fila própria de comandos serializáveis**.

- **Comando semântico.** Um comando é um dado puro: tipo estável, payload,
  status, tentativas, dependências e identificador da operação. O payload é o
  dado da operação (por exemplo, as variáveis de uma mutation), nunca uma
  requisição HTTP.
- **Execução pela função do desenvolvedor.** O comportamento de cada tipo fica
  em um `CommandHandler`, que por padrão executa a mesma função que a aplicação
  já declarou (por exemplo, a `mutationFn`). Por padrão, cada comando chama o
  endpoint da própria aplicação; envio em lote é uma estratégia opcional.
- **Declarar é registrar.** A declaração de uma operação offline, feita pela
  instância do motor ou de um adaptador, já registra o seu handler. Não existe
  uma segunda lista para o desenvolvedor manter.
- **Handler ausente não é erro.** Um comando restaurado cujo tipo ainda não foi
  registrado (por exemplo, de um módulo carregado sob demanda) fica aguardando
  o handler e é enviado quando ele for registrado. Estratégia, riscos e
  registro antecipado opcional na
  [ADR-0004](./0004-comandos-sem-handler.md).
- **Gravação por item.** Cada comando é um registro próprio na porta de
  armazenamento definida na [ADR-0003](./0003-nucleo-sem-dependencias.md).
- **Leitura fora da fila.** A biblioteca de leitura da aplicação (TanStack
  Query, na demonstração) continua responsável pelo cache; ela é integrada por
  um adaptador, que aplica a projeção da fila sobre os dados lidos.
- **Transição gradual.** A API v1 continua funcionando; as funcionalidades
  migram uma de cada vez.

O contrato com o backend não é pré-requisito: o envio padrão usa os endpoints
existentes. IDs gerados no cliente e chave de idempotência são suportados quando
a API os aceitar, e tratados nas Fases 3 e 5 do [roadmap](../ROADMAP.md).

## Alternativas consideradas

**Continuar sobre mutations pausadas.** Usar `scope` para ordem, um persister
incremental e um mapa de IDs externo ao TanStack. Menor esforço inicial, mas
cada limite vira um remendo sobre estruturas internas do `MutationCache`, que
não foram feitas para isso. Dependências e projeções continuariam sem lugar
natural.

**Guardar requisições HTTP cruas, interceptando o cliente HTTP.** Dispensa
declaração por operação, mas acopla a fila ao cliente HTTP, faz a forma de cada
requisição importar e exige respostas falsas para quem chamou, contrariando o
princípio de transparência.

**Adotar um banco local-first com sincronização** (por exemplo, RxDB ou
PowerSync). Resolve armazenamento e replicação, mas exige um protocolo de
sincronização no backend e troca o modelo de dados das aplicações. É pesado
para projetos que só precisam enfileirar escritas contra APIs REST existentes.

## Consequências

**Melhora:**

- ordem, dependências, retry e estado de cada comando ficam explícitos e
  testáveis;
- gravação por item elimina a regravação do snapshot a cada escrita;
- o registro duplicado da v1 desaparece;
- a interface pode listar, explicar e resolver falhas por comando.

**Piora:**

- o pacote passa a ter uma segunda fonte de estado, que precisa ser coerente
  com o cache de leitura (papel das projeções, Fase 6);
- mais código e mais contratos públicos para manter;
- payloads persistidos exigem versionamento e migração.

**Passa a ser obrigatório:**

- todo payload de comando ser serializável;
- todo tipo de comando ter um nome estável entre versões da aplicação;
- documentar no [glossário](../GLOSSARY.md) cada conceito novo.
