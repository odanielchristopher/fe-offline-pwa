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

## Dois perfis de uso

O pacote serve a dois perfis, e nenhum deles paga pelo outro:

- **Simples:** um CRUD que precisa aceitar escritas sem conexão. Usa a fila,
  o envio padrão e os adaptadores prontos, com a configuração mínima.
- **Campo:** uma aplicação usada sem rede por longos períodos, com pacotes de
  dados baixados, anexos, aparelhos compartilhados e lotes que o servidor julga
  em conjunto.

Toda capacidade nova entra como estratégia opcional, desligada por padrão. A
**receita mínima** de um CRUD simples é fixada por teste e não muda entre as
fases (ver [princípio 10](./PRINCIPLES.md#10-simples-por-padrão)).

## Demonstração como referência

A demonstração exercita os dois perfis. Usuários representa o perfil simples.
A partir da Fase 5, um **módulo de campo**, Vistorias, cresce junto com o pacote: cada fase
acrescenta a ele o caso que exercita, em vez de construí-lo inteiro no fim. O
módulo usa um domínio genérico e serve de prova de que o perfil de campo cabe
na API sem regras de domínio no pacote.

A validação final, antes da publicação, é a adoção por um projeto real.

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

### Ordem a partir da Fase 5

O que muda o formato do comando gravado vem primeiro. Depois que o pacote
estiver em aparelhos de usuários, cada mudança desse formato exige migrar
dados que estão nos dispositivos. As fases seguintes acrescentam capacidades
sobre um registro já estável.

### Fase 5 — Fundamentos do registro ✅

**Problema:** o comando gravado não tem versão, validade nem dono, e o servidor
não tem uma receita para não aplicar duas vezes o mesmo comando.

Decisões na [ADR-0010](./adr/0010-formato-e-ciclo-de-vida-do-registro.md).

- **Versão e migração:** cada tipo declara a versão do payload e as migrações
  das versões anteriores, aplicadas quando o tipo é declarado. Comandos
  órfãos seguem a [ADR-0004](./adr/0004-comandos-sem-handler.md);
- **validade:** idade máxima opcional, global ou por tipo, com ação declarada
  (descartar ou falhar) e um evento observável. Um comando vencido só sai por
  descarte ([ADR-0012](./adr/0012-comando-vencido-so-pode-ser-descartado.md));
- **fila por usuário:** o armazenamento é separado por um identificador do
  dono, e uma limpeza durável apaga fila e dados ligados a ele;
- **relatório da passagem:** `sync()` devolve o resumo do que foi enviado, do
  que falhou e de como cada falha foi classificada;
- **idempotência:** a [receita do servidor](./IDEMPOTENCY.md) documentada e
  demonstrada. A demonstração ganha um servidor pequeno à frente do
  json-server (que não aceita middlewares) e um cenário Playwright que derruba
  a resposta de propósito e mostra que o reenvio não duplica (feito);
- **portabilidade verificada:** o núcleo compila sem os tipos do DOM, e o
  gerador de IDs é uma escolha explícita: `crypto.randomUUID`, um UUID v4 a
  partir de `crypto.getRandomValues` ou, sem eles, `generateId` obrigatório;
- o módulo de campo, **Vistorias** (locais, itens de checklist e fotos), nasce
  com a fila separada por usuário (feito, sem fotos: anexos são a Fase 11).

### Fase 6 — Assunto, edição e compactação ✅

**Problema:** a aplicação não consegue perguntar se um registro tem
pendências, nem corrigir um comando antes do envio, e cada edição do mesmo
registro vira um comando.

Decisões na [ADR-0015](./adr/0015-assunto-edicao-e-compactacao.md).

- O tipo declara o **assunto** do comando (a entidade que ele altera). A faixa
  pode ser derivada do assunto, sem uma segunda declaração;
- consultar e descartar comandos por assunto;
- editar o payload de um comando ainda não enviado. Um comando que já teve
  tentativa recebe um novo ID, para a idempotência continuar correta;
- compactação opcional por tipo: substituir, combinar com uma função da
  aplicação ou manter todos (padrão);
- a tentativa é gravada antes do envio, então zero tentativas significa que o
  comando nunca saiu do aparelho;
- a [receita do servidor](./IDEMPOTENCY.md) guarda só os resultados de sucesso;
- Vistorias junta as respostas do mesmo item e permite corrigir o local antes do
  primeiro envio. O DevTools mostra o assunto e registra edições e compactações.

### Fase 7 — Dependências e IDs temporários ✅

**Problema:** por faixas, um comando pode sair antes do registro que ele cita, e
um registro criado sem conexão ainda não tem o ID do servidor.

Decisões na [ADR-0016](./adr/0016-dependencias-e-ids-temporarios.md).

- O tipo declara de quais registros o comando depende, e ele espera as escritas
  pendentes deles;
- o tipo declara onde a resposta traz o ID do servidor. O motor guarda a
  correspondência, e o handler converte os IDs no envio, sem reescrever a fila;
- o ID temporário e o do servidor contam como o mesmo registro na ordem, na
  consulta e no descarte;
- descartar a criação deixa os dependentes como falha, à espera de uma decisão;
- editar recupera um comando vencido;
- a aplicação acompanha um tipo de evento com `engine.on`;
- Vistorias cadastra um local sem conexão e abre uma vistoria nele;
- a troca de IDs é dispensável se a API aceitar IDs gerados no cliente.

### Fase 8 — Leitura e projeções otimistas ⏳

**Problema:** a camada de leitura é hoje a v1 por padrão, e o seu snapshot
único tem custo linear de gravação. Projeções e pré-carga dependem de uma
leitura definida.

- Definir o papel da v1 na leitura (resolve a pergunta em aberto sobre o
  destino da v1);
- o handler descreve o efeito de um comando pendente sobre os dados lidos;
- o adaptador de leitura aplica a projeção: itens criados ou alterados offline
  aparecem nas listas antes do envio;
- o cache de leitura separa os dados por dono e implementa `OwnerScopedStore`
  (ADR-0010);
- regra: a projeção nunca reimplementa regras do servidor; após a sincronização,
  o dado do servidor substitui a projeção.

### Fase 9 — Lote completo e grupos ⏳

**Problema:** o lote leva no máximo uma cabeça por faixa, e alguns servidores
precisam julgar juntos comandos que nasceram juntos.

- Opção de enviar vários comandos de uma faixa no mesmo lote, em ordem;
- grupos: comandos enfileirados juntos são enviados juntos;
- ADR sobre falha parcial: o que acontece com os comandos seguintes de uma
  faixa quando um item do lote falha.

### Fase 10 — Empacotamento prévio e campo de referência ⏳

- Build ESM com `.d.ts`, consumível por outro repositório sem publicação;
- o módulo de campo cobre fila por usuário, assunto, dependências, projeções e
  lote, e vira o exemplo de configuração do perfil de campo.

### Fase 11 — Anexos ⏳

Vem antes da pré-carga porque pacotes de dados também baixam arquivos.

- Porta `BlobStore` para arquivos e fotos, separados do payload dos comandos.
  O contrato não supõe `Blob` do navegador, para caber em outras plataformas;
- envio em duas fases: comando primeiro, arquivo depois, com o mesmo ID.

### Fase 12 — Pré-carga de dados ⏳

- Baixar, enquanto há conexão, os conjuntos de dados que o usuário precisará
  offline (a v1 só tem o que já foi visitado);
- registro dos pacotes baixados, download paginado e retomável, estimativa de
  espaço e validade dos dados;
- consultas para a aplicação: "este item está disponível offline?" e filtro
  ou busca sobre os dados baixados.

### Fase 13 — Conflitos ⏳

- Estratégia `ConflictPolicy`: servidor vence, cliente vence ou resolução
  manual pela interface; a regra de domínio é da aplicação.

### Fase 14 — Coordenação entre abas ⏳

- Apenas uma aba sincroniza por vez (Web Locks ou BroadcastChannel), por meio
  de uma porta que outras plataformas podem implementar sem efeito.

### Fase 15 — Publicação ⏳

- Separar núcleo, adaptadores de plataforma e de integração em pacotes;
- _peer dependencies_, versionamento semântico, licença e política de suporte;
- remover `import.meta.env.DEV` e, conforme a Fase 8, a v1;
- publicação como biblioteca independente, validada pela adoção de um projeto
  real.

### Fase 16 — React Native ❔

Depende de um projeto que precise dela.

- Adaptadores de plataforma: armazenamento (SQLite ou equivalente),
  conectividade e ciclo de vida do app (sincronizar ao voltar ao primeiro
  plano);
- os adaptadores TanStack e React existentes valem também no React Native;
- o painel do DevTools é web; no React Native, a API de inspeção continua
  disponível para uma ferramenta própria.

## Decisões tomadas

Registradas em [PRINCIPLES.md](./PRINCIPLES.md#decisões-de-direção) e nas ADRs:

- a fila guarda **comandos semânticos**, não requisições HTTP;
- **toda escrita passa pela fila**, mesmo online
  ([ADR-0009](./adr/0009-toda-escrita-passa-pela-fila.md));
- o envio padrão usa os **endpoints da própria aplicação**; lote é opcional;
- a leitura offline usa **respostas já obtidas e projeções**; pré-carga vem
  depois;
- **web primeiro, com núcleo portátil** verificado a partir da Fase 5;
- **simples por padrão:** o perfil de campo não muda a receita mínima.

## Perguntas em aberto

Resolva cada pergunta quando o trabalho correspondente exigir uma decisão.

1. **Nome e distribuição (Fase 15):** nome do pacote e se a evolução continua
   neste repositório ou em um monorepo próprio.
2. **Destino da v1 (Fase 8):** a v1 vira o adaptador de leitura, é distribuída
   como adaptador legado ou é removida?

## Como trabalhar em uma fase

1. Releia os [princípios](./PRINCIPLES.md); se a fase envolve uma escolha de
   arquitetura, escreva ou atualize uma ADR antes do código;
2. atualize o status da fase neste arquivo;
3. implemente com testes unitários; cenários de navegador quando houver
   comportamento offline real;
4. confirme que a receita mínima continua igual e acrescente ao módulo de
   campo o caso que a fase exercita;
5. atualize [API](./API.md), [Arquitetura](./ARCHITECTURE.md),
   [Limitações](./LIMITATIONS.md), o [glossário](./GLOSSARY.md) e o
   [CHANGELOG](../CHANGELOG.md);
6. marque a fase como concluída só com tudo isso entregue.
