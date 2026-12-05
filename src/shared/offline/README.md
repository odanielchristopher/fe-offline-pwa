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
