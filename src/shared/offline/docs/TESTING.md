# Estratégia de testes

## Suíte unitária

Local: `src/shared/offline/tests`.

```text
tests/
  adapters/
  core/
  react/
  test-utils.ts
```

- `adapters`: IndexedDB, throttle, flush, restore e remove;
- `core`: políticas, boot offline, sync, registry e descarte;
- `react`: projeção de status e reatividade dos seletores;
- `connectivity`: monitores de conectividade, sem navegador (rede falsa e
  timers falsos);
- `integrations`: adaptadores de integração, como a ponte com o TanStack.

Execute:

```bash
pnpm test
```

A Fase 2 acrescenta uma suíte de contrato compartilhada por
`MemoryStorage`, `WebStorage` e `IndexedDbStorage`, além de testes de
restauração e snapshots da fila, envio FIFO, confirmação local e no servidor,
handlers ausentes, falhas e descarte. A integração usa um `QueryClient` real e
verifica que uma escrita migrada não entra no snapshot da v1.

`tests/minimal-recipe.test.ts` fixa a receita mínima: a menor configuração de um
CRUD simples e os campos que ela grava. Uma mudança que precise alterar esse
teste contraria o [princípio 10](./PRINCIPLES.md#10-simples-por-padrão).

`pnpm test` também roda os testes de `server/`, a API de demonstração.
`server/idempotency-store.test.ts` verifica que só os resultados de sucesso são
guardados e repetidos ([receita](./IDEMPOTENCY.md)).

## Teste de navegador

Local: `tests/browser/offline-discard.spec.ts`.

O Playwright inicia API, build e preview. O cenário valida:

1. Service Worker ativo e Cache Storage preenchido;
2. query persistida;
3. mutation criada offline;
4. mutation presente no IndexedDB;
5. modo manual sem replay implícito;
6. reload já offline;
7. restauração da fila;
8. descarte pela interface;
9. persistência imediata da remoção;
10. ausência de request `DELETE` após reconexão.

Local: `tests/browser/offline-users.spec.ts`: criação, edição, restauração e
exclusão de usuários pela fila manual.

Local: `tests/browser/offline-users-idempotency.spec.ts`: o servidor grava o
usuário, a resposta se perde, e a nova tentativa com a mesma chave recebe o
resultado guardado, sem segundo registro.

Local: `tests/browser/offline-inspections.spec.ts`: o módulo de campo. Entrada
pela tela do técnico, vistoria criada, respondida e concluída offline, reload,
troca de técnico com "Guardar para depois" e com "Apagar alterações", e envio
na ordem da faixa. A observação escrita depois da resposta entra no mesmo
comando, e o local corrigido antes do envio chega ao servidor numa só criação.
Um local cadastrado offline é criado antes da vistoria, que chega com o ID do
servidor, mesmo quando a vistoria está à frente dele na fila. Um local recusado e
descartado deixa a vistoria como falha até o técnico escolher outro.

Os demais cenários entram já com um técnico (`tests/support/technician.ts`).

Local: `tests/browser/offline-api-unreachable.spec.ts`: com a rede do navegador
ativa e a API inacessível,

1. a interface mostra `Offline` com `navigator.onLine === true`;
2. uma escrita é enfileirada em vez de falhar;
3. quando a API volta, a verificação de saúde marca `Online`;
4. a sincronização manual envia a escrita.

```bash
pnpm test:browser
```

O cenário `offline-users.spec.ts` verifica os comandos no banco novo, descarte
durável de exclusão, restauração, envio na ordem POST, PATCH e DELETE e
ausência das mutations de Usuários no snapshot legado. Para verificar
estabilidade, rode o cenário três vezes:

```bash
pnpm exec playwright test tests/browser/offline-users.spec.ts --repeat-each=3
```

## DevTools

A suíte unitária verifica a decisão de envio em FIFO global e por faixas,
pausa de novos envios, histórico de lotes, backoff, leitura direta da
coleção, avisos ativos e limite do histórico. As classes extraídas têm testes
próprios: `EligibilityEvaluator`, `RetryPolicy`, `TransportDispatcher`,
`ListenerSet`, `WarningEvaluator` e `InspectionHistory`.

O painel React tem testes com Testing Library em jsdom
(`tests/devtools/react/offline-devtools.test.tsx`): posição do gatilho, fila
vazia, trilha de uma faixa longa com `⋯ N`, filtro por faixa, explicação de
um comando na fila, registro cujo ID não vai chegar, ID recebido no histórico,
confirmação de descarte, pausa e erro de leitura do
armazenamento. O jsdom não tem diálogo modal, então o teste substitui
`showModal` e `close`.

As regras puras do painel têm testes próprios, sem renderizar nada: formatos
de tempo, ordem de gravidade, cores do JSON, textos dos avisos, campos do
detalhe, estado do motor, linha do histórico, a visão geral das faixas
(ordem, busca, filtro, grupo saudável e trilha), os filtros por estado da
lista de comandos e a comparação do armazenamento com a fila. Os controllers
da lista de faixas e do armazenamento (leitura, erro e nova leitura) são
testados com `renderHook`. Os dados de exemplo ficam em
`tests/devtools/react/fixtures.ts`.

```bash
pnpm test:browser:dev
```

O cenário de desenvolvimento usa Vite e Chromium. Exercita a pausa, a visão
por faixas, o payload no detalhe e fora do armazenamento, o reenvio de uma
falha e o descarte, com a v1 online durante a pausa. Um segundo cenário roda
em 390×844 e confere o painel em tela cheia, o detalhe por cima da lista e o
**Voltar**. A suíte do preview verifica a ausência do botão em produção.

## Teste de carga

Local: `tests/performance/offline-snapshot-load.spec.ts`.

O cenário usa IndexedDB real no Chromium e mede:

- tamanho JSON aproximado do snapshot;
- primeira gravação;
- leitura;
- dez sobrescritas completas;
- quantidade de registros.

```bash
pnpm test:load
```

O teste confirma integridade e registro único, mas não impõe orçamento temporal.
Compare execuções no mesmo hardware ou ambiente de CI.

Ele mede structured clone e transações do snapshot já construído. Não isola:

- `dehydrate()`;
- renderização React;
- requests;
- execução da mutation;
- quota real disponível para cada origem/dispositivo.

## Checklist manual

### Offline Boot

- abrir online e carregar dados;
- confirmar Service Worker controlando a página;
- ativar Offline no DevTools;
- recarregar;
- confirmar App Shell e dados persistidos.

### Offline Read

- visitar queries marcadas com `meta.offline.persist`;
- conferir `clientState.queries` no registro `offline-cache`;
- repetir offline.

### Offline Write

- executar mutation habilitada offline;
- confirmar status pausado na UI;
- conferir `clientState.mutations`;
- recarregar offline e confirmar restauração.

### Synchronization

- no modo manual, reconectar e confirmar ausência de replay;
- acionar `sync()` e confirmar request;
- no descarte, confirmar remoção antes de reconectar;
- no modo automático, confirmar replay após reconexão.

## Gate de entrega

```bash
pnpm exec prettier --check src/shared/offline
pnpm lint
pnpm typecheck
pnpm test
pnpm test:browser
pnpm build
```

`pnpm typecheck` também compila o núcleo sem os tipos do DOM
(`tsconfig.offline-core.json`). Um erro só nessa etapa indica que o núcleo
passou a depender de uma API do navegador.
