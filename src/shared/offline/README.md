# Offline Query

Motor de comandos offline com armazenamento trocável e integrações React e
TanStack Query. A v1 continua disponível para persistência do cache e
mutations pausadas.

Este diretório é tratado como um **source package**: possui entrypoint, API
pública, contratos, testes e documentação próprios, mas ainda é compilado pelo
projeto hospedeiro. Consulte [Limitações](./docs/LIMITATIONS.md) antes de
extraí-lo para um pacote publicável.

## Fila de comandos

Crie o motor com um armazenamento e um monitor de conectividade. Declare as
mutations antes do boot quando suas definições já estiverem disponíveis.
Cada chamada a `adapter.mutationOptions` registra o handler e devolve as
opções para `useMutation`.

```ts
import {
  IndexedDbStorage,
  NavigatorConnectivity,
  OfflineEngine,
  TanStackOfflineAdapter,
} from '@shared/offline';

const engine = new OfflineEngine({
  storage: new IndexedDbStorage({ databaseName: 'customer-commands' }),
  connectivity: new NavigatorConnectivity(),
  sync: { mode: 'manual' },
});

const adapter = new TanStackOfflineAdapter(engine, { queryClient });

const deleteUser = adapter.mutationOptions({
  mutationKey: ['users', 'delete'],
  mutationFn: (id: string) => api.deleteUser(id),
  offline: { confirmation: 'local' },
});

await engine.restore();
// Use useMutation(deleteUser) para enfileirar e engine.sync() para enviar.
```

A confirmação padrão (`server`) entrega o resultado ou erro da API à mutation.
A confirmação `local` resolve com o comando persistido. Observe a lista com
`useCommands(engine)` e as confirmações em segundo plano pelo
`onBackgroundSuccess` do adaptador. Consulte a [API pública](./docs/API.md)
para os modos de envio e as opções de armazenamento.

### Perfil de campo

O exemplo acima é a receita mínima, e ela não muda. Um app de campo, usado por
várias pessoas no mesmo aparelho e por dias sem conexão, liga as opções de que
precisa:

```ts
const engine = new OfflineEngine({
  storage,
  connectivity,
  // Uma fila por usuário; com pendências do anterior, a aplicação decide.
  owner: { onChange: (change) => askKeepOrClear(change) },
  // Comandos parados há mais de 7 dias falham com o tipo `expired`.
  expiry: { maxAgeMs: 7 * 24 * 60 * 60 * 1000, action: 'fail' },
  // Tipos removidos do código: descartar ou falhar o que ficou gravado.
  retiredTypes: { 'visits.legacy-note': 'discard' },
});

await engine.setOwner(signedInUserId);

adapter.mutationOptions({
  mutationKey: ['visits', 'answer'],
  mutationFn: (payload: AnswerV2, { commandId }) =>
    api.answer(payload, { idempotencyKey: commandId }),
  offline: {
    confirmation: 'local',
    // A visita que a resposta altera. A ordem de envio segue o assunto.
    subject: (payload) => ({ entity: 'visit', id: payload.visitId }),
    // Responder de novo a mesma pergunta atualiza o comando que ainda não saiu.
    compact: (previous, next) =>
      previous.questionId === next.questionId ? next : undefined,
    // O formato mudou: comandos gravados na versão 1 são convertidos.
    version: 2,
    migrate: { 1: (old: AnswerV1) => ({ ...old, note: '' }) },
  },
});
```

Com o assunto, a aplicação consulta e descarta as pendências de um registro
(`engine.commandsOf`, `engine.discardSubject`) e corrige um comando na fila com
`engine.edit(id, payload)`.

Um registro criado sem conexão pode ser citado antes de existir no servidor. O tipo que o
cria diz onde vem o ID definitivo, e o que o cita declara a dependência:

```ts
adapter.mutationOptions({
  mutationKey: ['sites', 'create'],
  mutationFn: (site: NewSite) => api.createSite(site),
  offline: {
    confirmation: 'local',
    subject: ({ id }) => ({ entity: 'site', id }), // ID temporário
    serverId: (created) => created.id,
  },
});

adapter.mutationOptions({
  mutationKey: ['visits', 'create'],
  mutationFn: (visit: NewVisit, { resolveId }) =>
    api.createVisit({ ...visit, siteId: resolveId('site', visit.siteId) }),
  offline: {
    confirmation: 'local',
    subject: ({ id }) => ({ entity: 'visit', id }),
    dependsOn: ({ siteId }) => [{ entity: 'site', id: siteId }],
  },
});
```

Com `sync: { order: 'lanes' }`, a visita espera só o local dela. A API explica a
[fila e as faixas](./docs/API.md#fila-posição-e-faixas) com um exemplo.

`engine.sync()` resolve com o relatório da passagem. O motor envia cada comando
pelo menos uma vez; use o `commandId` como chave de idempotência e siga a
[receita do servidor](./docs/IDEMPOTENCY.md). O módulo Vistorias da
demonstração (`src/modules/Inspections`) usa este perfil.

## V1

### Responsabilidades

O pacote:

- configura e expõe o `QueryClient`;
- seleciona queries que podem ser desidratadas;
- seleciona e restaura mutations pausadas;
- registra as `mutationFn` necessárias após reload;
- persiste o snapshot TanStack no IndexedDB;
- controla sincronização automática ou manual;
- expõe seletores React para status e mutations enfileiradas;
- descarta mutations pausadas autorizadas explicitamente.

O projeto consumidor:

- define queries, mutations e suas chaves;
- declara quais operações funcionam offline;
- decide quais mutations podem ser descartadas;
- define textos, toasts, badges, bloqueios e confirmações;
- implementa optimistic update e rollback quando necessários;
- define o que significa “online” além de `navigator.onLine`;
- resolve conflitos de negócio e erros permanentes.

### Requisitos atuais

- React;
- TanStack Query v5;
- `@tanstack/react-query-persist-client`;
- IndexedDB;
- ambiente compatível com `import.meta.env.DEV`;
- `PersistQueryClientProvider` montado pelo consumidor.

### Entrypoint público

Importe APIs somente de `@shared/offline`:

```ts
import {
  IndexedDbPersister,
  OfflineMutationRegistry,
  OfflineQueryClient,
  useOfflineStatus,
  useQueuedMutations,
} from '@shared/offline';
```

Imports diretos de `core`, `adapters`, `ports` ou `react` são considerados
detalhes de implementação.

### Configuração mínima

#### 1. Defina mutations canônicas

```ts
export const deleteCompanyMutationOptions = mutationOptions({
  mutationKey: ['companies', 'delete'],
  mutationFn: async (companyId: string) => {
    await api.delete(`/companies/${companyId}`);
    return companyId;
  },
  networkMode: 'online',
  meta: {
    offline: {
      enabled: true,
      discardable: true,
    },
  },
});
```

`enabled` permite pausa e persistência conforme a política configurada.
`discardable` autoriza apenas o descarte explícito; ele não descarta nada
automaticamente.

#### 2. Registre as mutations restauráveis

```ts
const mutationRegistry = new OfflineMutationRegistry().register(
  deleteCompanyMutationOptions,
);
```

O registro deve existir antes da restauração porque funções não são
serializadas no IndexedDB.

#### 3. Crie o cliente offline

```ts
export const offlineQueryClient = new OfflineQueryClient({
  persister: new IndexedDbPersister({
    databaseName: 'customer-portal',
  }),
  mutationRegistry,
  persistence: {
    strategy: { mode: 'explicit' },
    buster: '1',
  },
  mutations: {
    strategy: { mode: 'explicit' },
  },
  sync: {
    mode: 'manual',
  },
});
```

#### 4. Monte o provider

```tsx
<PersistQueryClientProvider
  client={offlineQueryClient.queryClient}
  persistOptions={offlineQueryClient.persistOptions}
  onSuccess={() => offlineQueryClient.onRestoreSuccess()}
>
  <App />
</PersistQueryClientProvider>
```

Não altere `persistOptions.dehydrateOptions` no provider: os predicados ali
representam as políticas efetivas do pacote.

#### 5. Marque queries persistentes

```ts
useQuery({
  queryKey: ['companies'],
  queryFn: listCompanies,
  meta: {
    offline: { persist: true },
  },
});
```

Somente queries em estado `success` são persistidas.

#### 6. Detecte a API fora do ar (opcional)

Por padrão, "online" significa apenas que o navegador tem rede. Para que a API
só conte como online quando responde, use um monitor de conectividade e ligue-o
ao TanStack Query:

```ts
import {
  HealthCheckConnectivity,
  TanStackConnectivityBridge,
} from '@shared/offline';

const connectivity = new HealthCheckConnectivity({
  url: 'https://api.example.com/health',
});

new TanStackConnectivityBridge(connectivity).connect();
```

Com a API fora do ar e o navegador online, queries e mutations pausam como se
estivessem offline, e as escritas vão para a fila em vez de falhar. Detalhes em
[API pública](./docs/API.md#conectividade).

### Integração com a interface

```tsx
const status = useOfflineStatus(offlineQueryClient);

const queuedDeletes = useQueuedMutations<unknown, Error, string>(
  offlineQueryClient,
  {
    exact: true,
    mutationKey: deleteCompanyMutationOptions.mutationKey,
  },
);
```

O pacote retorna fatos; a interface decide a experiência. Por exemplo, um item
com exclusão pendente pode bloquear edição e exibir uma ação de cancelamento.

### Descarte

```ts
const result = await offlineQueryClient.discardQueuedMutations({
  exact: true,
  mutationKey: deleteCompanyMutationOptions.mutationKey,
  predicate: (mutation) => mutation.state.variables === companyId,
});
```

O descarte:

1. seleciona candidatos;
2. rejeita mutations inseguras;
3. remove as autorizadas do `MutationCache`;
4. persiste e força o flush do snapshot atualizado;
5. retorna `discarded` e `rejected`.

Ele não executa callbacks, rollback nem resolve a Promise de um
`mutateAsync()` já pausado.

## Documentação

- [API pública](./docs/API.md)
- [Arquitetura e fluxos](./docs/ARCHITECTURE.md)
- [Estados do comando](./docs/COMMAND_STATES.md)
- [Limitações e fronteiras](./docs/LIMITATIONS.md)
- [Estratégia de testes](./docs/TESTING.md)
- [Princípios](./docs/PRINCIPLES.md)
- [Roadmap de evolução](./docs/ROADMAP.md)
- [Registro de decisões (ADRs)](./docs/adr/README.md)
- [Glossário](./docs/GLOSSARY.md)
- [Changelog](./CHANGELOG.md)
- [Guia para agentes e desenvolvedores](./AGENTS.md)

## Validação

```bash
pnpm test
pnpm test:browser
pnpm test:load
pnpm lint
pnpm typecheck
pnpm build
```
