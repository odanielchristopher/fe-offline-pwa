# fe-offline-pwa

Biblioteca reutilizável **Offline Query** para aplicações React com
[TanStack Query v5](https://tanstack.com/query), acompanhada de uma PWA de
demonstração (cadastro de empresas e usuários) que a consome.

A biblioteca, em [`src/shared/offline`](./src/shared/offline), resolve quatro
problemas de aplicações que precisam funcionar sem conexão:

- **Offline boot:** abrir a aplicação sem rede, com o App Shell servido pelo
  Service Worker;
- **Offline read:** exibir dados de queries já carregadas, persistidas em
  IndexedDB;
- **Offline write:** enfileirar mutations feitas sem conexão e mantê-las após
  um reload;
- **Sincronização:** retomar a fila automaticamente ou sob comando explícito, e
  permitir descartar operações pendentes autorizadas.

Em vez de criar uma segunda fila ou uma base local de entidades, a biblioteca
reaproveita o `QueryCache` e o `MutationCache` do próprio TanStack Query. Ela
adiciona políticas de persistência, um registro de funções restauráveis, um
adaptador de armazenamento e hooks headless para a interface.

## Sumário

- [Como executar](#como-executar)
- [Arquitetura](#arquitetura)
- [Usando o pacote offline](#usando-o-pacote-offline)
- [A aplicação de demonstração](#a-aplicação-de-demonstração)
- [Testes e qualidade](#testes-e-qualidade)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Limitações](#limitações)
- [Documentação](#documentação)

## Como executar

Requisitos: Node.js 22+ e pnpm 10+.

```bash
pnpm install
```

Inicie a API simulada e a aplicação em terminais separados:

```bash
pnpm start:api
```

```bash
pnpm start:dev
```

A aplicação abre em `http://localhost:3000` e a API (`json-server`) responde em
`http://localhost:3001`. Para testar o Service Worker e o boot offline, use a
build de produção:

```bash
pnpm build && pnpm preview
```

## Arquitetura

| Componente                                                      | Papel                                                                            | Padrão             |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------ |
| `OfflineQueryClient`                                            | Cria o `QueryClient`, aplica as políticas e coordena sync e descarte             | Facade, composição |
| `OfflineMutationRegistry`                                       | Liga cada `mutationKey` à sua `mutationFn` antes da restauração                  | Registry           |
| `OfflinePersister`                                              | Porta de persistência: `persistClient`, `restoreClient`, `removeClient`, `flush` | Port               |
| `IndexedDbPersister`                                            | Adaptador padrão: snapshot único, gravações agrupadas e serializadas             | Adapter            |
| Estratégias `all` / `explicit` / `custom`                       | Decidem quais queries e mutations participam do modo offline                     | Strategy           |
| `useOfflineStatus`, `useQueuedMutations`, `useIsMutationQueued` | Expõem o estado para a interface, sem impor UI                                   | Hooks headless     |

A divisão de responsabilidades é intencional:

- o **Service Worker** (via `vite-plugin-pwa`) guarda apenas o App Shell e os
  arquivos estáticos; nenhuma resposta da API é cacheada nele;
- o **TanStack Query + IndexedDB** guardam o estado do servidor;
- a **aplicação** decide textos, bloqueios, confirmações, rollback e conflitos.

## Usando o pacote offline

Importe sempre pela entrada pública `@shared/offline`. As pastas `core`,
`adapters`, `ports` e `react` são detalhes de implementação.

### 1. Declare mutations canônicas

```ts
import { mutationOptions } from '@tanstack/react-query';

export const deleteCompanyMutationOptions = mutationOptions({
  mutationKey: ['companies', 'delete'],
  mutationFn: async (companyId: string) => {
    await api.delete(`/companies/${companyId}`);
    return companyId;
  },
  networkMode: 'online',
  meta: {
    offline: { enabled: true, discardable: true },
  },
});
```

`enabled` habilita a pausa e a persistência da mutation. `discardable` apenas
autoriza um descarte explícito; nada é descartado automaticamente.

### 2. Registre as mutations e crie o cliente

```ts
import {
  IndexedDbPersister,
  OfflineMutationRegistry,
  OfflineQueryClient,
} from '@shared/offline';

const mutationRegistry = new OfflineMutationRegistry()
  .register(createCompanyMutationOptions)
  .register(deleteCompanyMutationOptions);

export const offlineQueryClient = new OfflineQueryClient({
  persister: new IndexedDbPersister({ databaseName: 'customer-portal' }),
  mutationRegistry,
  persistence: {
    strategy: { mode: 'explicit' },
    buster: '1', // mude quando o formato persistido deixar de ser compatível
  },
  mutations: {
    strategy: { mode: 'explicit' },
    // Política da aplicação após cada mutation bem-sucedida
    onSuccess: (mutation, client) =>
      client.invalidateQueries({ queryKey: ['companies'] }),
  },
  sync: { mode: 'manual' }, // ou 'automatic'
});
```

Funções não são serializadas no IndexedDB: toda mutation offline precisa estar
registrada **antes** da restauração, para que a fila volte a funcionar após um
reload.

### 3. Monte o provider

```tsx
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';

<PersistQueryClientProvider
  client={offlineQueryClient.queryClient}
  persistOptions={offlineQueryClient.persistOptions}
  onSuccess={() => offlineQueryClient.onRestoreSuccess()}
>
  <App />
</PersistQueryClientProvider>;
```

### 4. Marque as queries que podem ser persistidas

```ts
useQuery({
  queryKey: ['companies'],
  queryFn: listCompanies,
  meta: { offline: { persist: true } },
});
```

Só queries em estado `success` entram no snapshot. A configuração local em
`meta.offline` sempre prevalece sobre a estratégia global, então uma query
sensível pode recusar a persistência mesmo no modo `all`.

### 5. Consuma o estado na interface

```tsx
import { useIsMutationQueued, useOfflineStatus } from '@shared/offline';

function SyncBadge() {
  const status = useOfflineStatus(offlineQueryClient);

  return (
    <>
      <span>{status.isOnline ? 'Online' : 'Offline'}</span>
      {status.queuedMutationCount > 0 && (
        <span>{status.queuedMutationCount} pendente(s)</span>
      )}
      {status.canSync && <button onClick={status.sync}>Sincronizar</button>}
    </>
  );
}

const isDeletionQueued = useIsMutationQueued<unknown, Error, string>(
  offlineQueryClient,
  {
    exact: true,
    mutationKey: deleteCompanyMutationOptions.mutationKey,
    predicate: (mutation) => mutation.state.variables === company.id,
  },
);
```

### 6. Descarte uma operação pendente

```ts
const { discarded, rejected } = await offlineQueryClient.discardQueuedMutations(
  {
    exact: true,
    mutationKey: deleteCompanyMutationOptions.mutationKey,
    predicate: (mutation) => mutation.state.variables === companyId,
  },
);
```

Só é descartada a mutation pendente, pausada, registrada, habilitada e marcada
com `discardable: true`. As demais voltam em `rejected` com o motivo
(`already-running`, `not-paused`, `not-offline-enabled` ou `not-discardable`).
A remoção é gravada no IndexedDB antes de a Promise resolver, então a operação
não reaparece após recarregar. O descarte não executa rollback nem callbacks;
para operações descartáveis, prefira `mutate()` a `mutateAsync()`.

### Detecte a API fora do ar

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
[API pública](./src/shared/offline/docs/API.md#conectividade).

### Tipando o `meta`

O pacote exporta os formatos de `meta` que ele lê. A aplicação os combina com
seus próprios campos no `Register` do TanStack Query:

```ts
import type { OfflineMutationMeta, OfflineQueryMeta } from '@shared/offline';

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: OfflineQueryMeta & { entities?: Entity[] };
    mutationMeta: OfflineMutationMeta & { invalidates?: Entity[] };
  }
}
```

### Trocando o armazenamento

`IndexedDbPersister` é só a implementação padrão. Qualquer classe que estenda
`OfflinePersister` pode substituí-lo, desde que preserve a ordem das gravações
e a garantia de `flush()`:

```ts
class MyPersister extends OfflinePersister {
  persistClient(client) {
    /* ... */
  }
  restoreClient() {
    /* ... */
  }
  removeClient() {
    /* ... */
  }
  flush() {
    /* ... */
  }
}
```

## A aplicação de demonstração

A PWA de cadastro usa o pacote em duas funcionalidades independentes, sem
alterar os arquivos internos de `src/shared/offline`:

- **Empresas** (`/empresas`): listagem persistida; criação, edição e exclusão
  offline; uma exclusão pendente bloqueia a edição e oferece "Cancelar
  exclusão";
- **Usuários** (`/usuarios`): mesmo fluxo, integrado só pela API pública. As
  decisões e limitações dessa integração estão em
  [`src/modules/Users/OFFLINE.md`](./src/modules/Users/OFFLINE.md).

O cabeçalho mostra a conectividade e o botão "Sincronizar", pois a aplicação usa
sincronização manual. A configuração concreta fica em
[`src/shared/lib/query-client.ts`](./src/shared/lib/query-client.ts), incluindo
a política de invalidação por entidade (`meta.invalidates` / `meta.entities`),
que pertence à aplicação e não ao pacote.

A API simulada usa `json-server` sobre `database.json`. Cada usuário guarda só o
`companyId`, e `_embed=company` inclui os dados atuais da empresa na resposta:

- `GET /users?_embed=company&_page=1&_per_page=8`
- `GET /companies?_page=1&_per_page=8`

### Testando offline manualmente

1. Rode `pnpm build && pnpm preview` com a API ligada e abra as listagens.
2. No DevTools, ative **Offline** em _Network_ e recarregue: a aplicação abre
   com os dados já carregados.
3. Crie, edite ou exclua um registro: a operação fica pendente.
4. Recarregue ainda offline: a fila continua lá.
5. Volte a ficar online e clique em **Sincronizar**.

## Testes e qualidade

| Comando             | O que verifica                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm test`         | Testes unitários (Vitest + `fake-indexeddb`): adaptador, políticas, registry, sync, descarte e hooks |
| `pnpm test:browser` | Cenários Playwright no Chromium: boot offline, fila persistida, reload, sync manual e descarte       |
| `pnpm test:load`    | Custo do snapshot único no IndexedDB real com volumes pequeno, médio e grande                        |
| `pnpm lint`         | ESLint                                                                                               |
| `pnpm format:check` | Prettier                                                                                             |
| `pnpm typecheck`    | TypeScript                                                                                           |
| `pnpm build`        | Build de produção com Service Worker                                                                 |

Os testes unitários ficam em
[`src/shared/offline/tests`](./src/shared/offline/tests), divididos em
`adapters`, `core` e `react`. Os testes de navegador iniciam a API e o preview
da build sozinhos. Os tempos do teste de carga servem para comparar execuções no
mesmo ambiente, não como limites universais.

A CI do GitHub Actions roda lint, typecheck e testes unitários a cada push e
pull request. Os commits seguem o
[Conventional Commits](https://www.conventionalcommits.org/), validados pelo
commitlint via husky.

## Estrutura do projeto

```text
src/
  modules/
    Companies/          # funcionalidade de empresas (consumidora do pacote)
    Users/              # funcionalidade de usuários (consumidora do pacote)
  shared/
    offline/            # biblioteca Offline Query
      index.ts          # entrada pública
      core/             # OfflineQueryClient, OfflineMutationRegistry
      ports/            # OfflinePersister
      adapters/         # IndexedDbPersister
      react/            # hooks headless
      docs/             # API, arquitetura, limitações e testes
      tests/            # testes unitários
    lib/query-client.ts # configuração do pacote nesta aplicação
    pwa/                # aviso de atualização do Service Worker
tests/
  browser/              # cenários Playwright
  performance/          # teste de carga do snapshot
```

## Limitações

- O snapshot é um registro único: cada mudança regrava o cache desidratado
  inteiro, e o custo cresce com o volume persistido.
- `navigator.onLine` não prova que a API está saudável; a aplicação pode
  integrar um health check ao `onlineManager` do TanStack.
- Não há coordenação entre abas, ordenação de operações dependentes nem
  resolução genérica de conflitos: essas regras são do domínio.
- O descarte não encerra a Promise de um `mutateAsync()` já retornado.
- Para virar um pacote npm independente, ainda faltam build própria, peer
  dependencies e a remoção da dependência de `import.meta.env.DEV`.

Detalhes em [`LIMITATIONS.md`](./src/shared/offline/docs/LIMITATIONS.md).

## Documentação

- [README do pacote](./src/shared/offline/README.md)
- [API pública](./src/shared/offline/docs/API.md)
- [Arquitetura e fluxos](./src/shared/offline/docs/ARCHITECTURE.md)
- [Limitações e fronteiras](./src/shared/offline/docs/LIMITATIONS.md)
- [Estratégia de testes](./src/shared/offline/docs/TESTING.md)
- [Princípios](./src/shared/offline/docs/PRINCIPLES.md)
- [Roadmap de evolução](./src/shared/offline/docs/ROADMAP.md)
- [Registro de decisões (ADRs)](./src/shared/offline/docs/adr/README.md)
- [Glossário](./src/shared/offline/docs/GLOSSARY.md)
- [Changelog do pacote](./src/shared/offline/CHANGELOG.md)
- [Guia para agentes e desenvolvedores](./AGENTS.md)
