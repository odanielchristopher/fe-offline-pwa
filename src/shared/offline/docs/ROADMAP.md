# Roadmap

Plano de evolução do pacote: de uma camada de políticas sobre o TanStack Query
(v1) para um **motor offline genérico**, reutilizável em qualquer sistema que
precise funcionar sem conexão.

A evolução é incremental. Cada fase é pequena, deixa o sistema funcionando e só
termina com testes e documentação atualizados. Nenhuma fase reescreve o pacote
de uma vez.

Toda fase segue os [princípios](./PRINCIPLES.md). Em especial, desde a Fase 1
o código novo nasce no **núcleo sem dependências** ou em um **adaptador** (ver
[ADR-0003](./adr/0003-nucleo-sem-dependencias.md)).

## Motivação

O pacote nasceu como trabalho da disciplina de Reuso de Software e resolve bem
o caso simples: persistir queries e retomar mutations pausadas. Soluções
offline construídas em sistemas reais tendem a ficar acopladas ao próprio
domínio. O objetivo é reunir o que é genérico desse tipo de solução em um
pacote que reduza o tempo de construção do próximo sistema offline.

## Como ler as fases

| Status          | Significado                                         |
| --------------- | --------------------------------------------------- |
| ✅ Concluída    | Entregue, testada e documentada                     |
| 🔄 Em andamento | Trabalho iniciado                                   |
| ⏳ Planejada    | Escopo definido, ainda não iniciada                 |
| ❔ Em aberto    | Depende de uma decisão ou de uma pergunta em aberto |

## Fases

### Fase 0 — Preparação ✅

Base para que outra pessoa (ou uma IA) consiga continuar o trabalho.

- Este roadmap e os [princípios](./PRINCIPLES.md);
- [glossário](./GLOSSARY.md) com o vocabulário do pacote;
- registro de decisões em [ADRs](./adr/README.md);
- contexto para agentes em [`AGENTS.md`](../AGENTS.md);
- [registro de mudanças](../CHANGELOG.md).

### Fase 1 — Monitor de conectividade ✅

**Problema:** `navigator.onLine` não prova que a API está acessível.

- Primeira peça do núcleo: porta `ConnectivityMonitor`, sem dependências;
- adaptadores `NavigatorConnectivity` (estado do navegador) e
  `HealthCheckConnectivity` (consulta periódica a um endpoint);
- adaptador de integração que alimenta o `onlineManager` do TanStack, usado
  pela v1 na aplicação de demonstração.

**Pronto quando:** a demonstração detecta uma API fora do ar com o navegador
online, coberto por testes unitários (sem navegador) e por um cenário
Playwright.

### Fase 2 — Armazenamento e fila de comandos ✅

**Problema:** mutations pausadas não têm ordem, dependências nem gravação por
item, e a v1 só oferece IndexedDB. Ver
[ADR-0001](./adr/0001-fila-propria-de-comandos.md).

- Porta de armazenamento com contrato pequeno e assíncrono, e adaptadores
  `MemoryStorage`, `WebStorage` (`sessionStorage`/`localStorage`) e
  `IndexedDbStorage`, cada um declarando suas garantias;
- `CommandQueue`: enfileirar, listar, mudar status e descartar comandos, um
  registro por comando;
- máquina de estados do comando documentada e eventos por transição;
- declaração única: declarar uma operação offline registra o seu handler;
- estratégias `missingHandler` (`wait` ou `strict`) e registro antecipado
  por import, conforme a [ADR-0004](./adr/0004-comandos-sem-handler.md);
- envio mínimo FIFO, com gatilhos manual e automático e confirmação
  `server` ou `local`, conforme a [ADR-0005](./adr/0005-confirmacao-e-fifo.md);
- adaptador TanStack e o hook React `useCommands`;
- Usuários migrou para a fila de comandos. Empresas segue com a v1;
- contrato dos três armazenamentos, testes do núcleo e das integrações, e
  cenário Playwright com gravação offline, reload e envio FIFO.

### Fase 3 — Motor de sincronização ✅

- `SyncEngine` com FIFO único por padrão e FIFO por faixa opcional;
- envio unitário padrão e transporte em lote para APIs que o aceitam;
- retry com backoff persistido, gatilhos manual, reconexão e intervalo,
  classificação configurável e ações para falhas terminais;
- ID da operação disponível para deduplicação quando a API aceitar;
- Usuários demonstra isolamento de falhas por registro e classificação
  da API. Lote e idempotência são verificados com um transporte de teste.
- Garantias e divisão de responsabilidades na
  [ADR-0006](./adr/0006-sincronizacao-por-faixas.md).

### Fase 4 — Ferramentas de desenvolvimento ✅

**Problema:** um motor offline é difícil de depurar sem enxergar a fila. O
TanStack Query resolve isso para o cache com o seu DevTools; o motor precisa do
equivalente.

- Avisos em desenvolvimento: tipo de comando desconhecido, faixa bloqueada,
  comando antigo demais, armazenamento sem as garantias pedidas;
- painel de inspeção: comandos por estado e faixa, histórico de transições,
  tentativas, erros, conectividade e o conteúdo do armazenamento;
- ações de depuração: reenviar, descartar e pausar envios;
- o núcleo fornece a API de inspeção e os eventos; o painel é um adaptador de
  integração (React), habilitado no build de desenvolvimento da aplicação.

O painel inspeciona o motor usado por Usuários. A pausa mantém a
conectividade real disponível para as consultas e para Empresas. Consulte a
[ADR-0007](./adr/0007-inspecao-do-motor.md) e a [API](./API.md#ferramentas-de-desenvolvimento).

Para fechar a fase, o `SyncEngine` foi dividido em `EligibilityEvaluator`,
`SyncScheduler`, `TransportDispatcher` e `RetryPolicy`, e o inspetor em
`InspectionHistory` e `WarningEvaluator`. O motor passou a emitir `dispatched`
e `reopened` em vez de o inspetor deduzi-los. O painel ganhou a visão por
faixas, a trilha com começo e fim, layouts para tablet e celular e estilo
próprio ([ADR-0008](./adr/0008-estilo-do-devtools-com-tailwind-isolado.md)).

### Fase 5 — Dependências e IDs temporários ⏳

- Comandos declaram de quais outros dependem;
- `IdMapper` troca IDs temporários pelos do servidor nos comandos seguintes;
- dispensável, em boa parte, se a API aceitar IDs gerados no cliente.

### Fase 6 — Projeções otimistas ⏳

- O handler descreve o efeito de um comando pendente sobre os dados lidos;
- o adaptador de leitura aplica a projeção: itens criados ou alterados offline
  aparecem nas listas antes do envio;
- regra: a projeção nunca reimplementa regras do servidor; após a sincronização,
  o dado do servidor substitui a projeção.

### Fase 7 — Pré-carga de dados ⏳

- Baixar, enquanto há conexão, os conjuntos de dados que o usuário precisará
  offline (a v1 só tem o que já foi visitado);
- download paginado e retomável, estimativa de espaço e validade dos dados.

### Fase 8 — Conflitos ⏳

- Estratégia `ConflictPolicy`: servidor vence, cliente vence ou resolução
  manual pela interface; a regra de domínio é da aplicação.

### Fase 9 — Anexos ⏳

- Porta `BlobStore` para arquivos e fotos, separados do payload dos comandos;
- envio em duas fases: comando primeiro, arquivo depois.

### Fase 10 — Coordenação entre abas ⏳

- Apenas uma aba sincroniza por vez (Web Locks ou BroadcastChannel).

### Fase 11 — Publicação ⏳

- Separar núcleo, adaptadores de plataforma e de integração em pacotes;
- build ESM, declarações `.d.ts` e _peer dependencies_;
- remover a v1 (ou mantê-la como adaptador legado) e `import.meta.env.DEV`;
- publicação como biblioteca independente.

## Decisões tomadas

Registradas em [PRINCIPLES.md](./PRINCIPLES.md#decisões-de-direção) e nas ADRs:

- a fila guarda **comandos semânticos**, não requisições HTTP;
- o envio padrão usa os **endpoints da própria aplicação**; lote é opcional;
- a leitura offline usa **respostas já obtidas e projeções**; pré-carga vem
  depois;
- **web primeiro, com núcleo portátil**.

## Perguntas em aberto

Resolva cada pergunta quando o trabalho correspondente exigir uma decisão.

1. **Nome e distribuição (Fase 11):** nome do pacote e se a evolução continua
   neste repositório ou em um monorepo próprio.
2. **Destino da v1 (Fase 11):** a API v1 será removida ou distribuída como
   adaptador legado?
3. **Formato do payload e comandos órfãos:** como versionar e migrar
   payloads e tipos gravados quando uma operação muda, é renomeada ou removida.
   Ponto de partida na [ADR-0004](./adr/0004-comandos-sem-handler.md): avisos
   em desenvolvimento, idade máxima configurável e migração de tipos.

## Como trabalhar em uma fase

1. Releia os [princípios](./PRINCIPLES.md); se a fase envolve uma escolha de
   arquitetura, escreva ou atualize uma ADR antes do código;
2. atualize o status da fase neste arquivo;
3. implemente com testes unitários; cenários de navegador quando houver
   comportamento offline real;
4. atualize [API](./API.md), [Arquitetura](./ARCHITECTURE.md),
   [Limitações](./LIMITATIONS.md), o [glossário](./GLOSSARY.md) e o
   [CHANGELOG](../CHANGELOG.md);
5. marque a fase como concluída só com tudo isso entregue.
