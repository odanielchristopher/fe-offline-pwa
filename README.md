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

Usuários e Vistorias usam um motor com fila de comandos, armazenamento por
item e confirmação local ou no servidor. Empresas usa as mutations pausadas da
v1. O TanStack Query mantém o cache de leitura das três funcionalidades.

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

Requisitos: Node.js 22.18+ (roda a API em TypeScript sem compilar) e pnpm 10+.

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

A aplicação abre em `http://localhost:3000` e a API responde em
`http://localhost:3001`: um proxy pequeno (`server/api.ts`) aplica a
[receita de idempotência](./src/shared/offline/docs/IDEMPOTENCY.md#demonstração)
e repassa as requisições ao `json-server`, que roda numa porta interna livre.
Se a porta 3001 estiver ocupada, a API avisa e encerra; use `API_PORT` e ajuste
`VITE_API_URL` no `.env`.

Para testar o Service Worker e o boot offline, use a build de produção:

```bash
pnpm build && pnpm preview
```

## Arquitetura

| Componente                                                      | Papel                                                                            | Padrão              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------- |
| `OfflineEngine`, `CommandQueue`                                 | Persistem e enviam comandos em FIFO, com sincronização manual ou automática      | Fachada, observador |
| `OfflineStorage`                                                | Porta para adaptadores em memória, Web Storage e IndexedDB                       | Porta, adaptador    |
| `TanStackOfflineAdapter`, `useCommands`                         | Integram declaração de mutations e observação da fila                            | Adaptador, hook     |
| `OfflineQueryClient`                                            | Cria o `QueryClient`, aplica as políticas e coordena sync e descarte             | Facade, composição  |
| `OfflineMutationRegistry`                                       | Liga cada `mutationKey` à sua `mutationFn` antes da restauração                  | Registry            |
| `OfflinePersister`                                              | Porta de persistência: `persistClient`, `restoreClient`, `removeClient`, `flush` | Port                |
| `IndexedDbPersister`                                            | Adaptador padrão: snapshot único, gravações agrupadas e serializadas             | Adapter             |
| Estratégias `all` / `explicit` / `custom`                       | Decidem quais queries e mutations participam do modo offline                     | Strategy            |
| `useOfflineStatus`, `useQueuedMutations`, `useIsMutationQueued` | Expõem o estado para a interface, sem impor UI                                   | Hooks headless      |

A divisão de responsabilidades é intencional:

- o **Service Worker** (via `vite-plugin-pwa`) guarda apenas o App Shell e os
  arquivos estáticos; nenhuma resposta da API é cacheada nele;
- o **TanStack Query + IndexedDB** guardam o estado do servidor;
- a **aplicação** decide textos, bloqueios, confirmações, rollback e conflitos.

## Usando o pacote offline

Importe pela entrada pública `@shared/offline`. Para novas escritas, declare
as operações no adaptador e restaure a fila no boot. Veja o
[exemplo do motor](./src/shared/offline/README.md#fila-de-comandos).

### Configuração da v1

As etapas abaixo descrevem o fluxo da v1, usado pelo cache de leitura e pelas
escritas de Empresas.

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
    queryMeta: OfflineQueryMeta & { dependsOn?: Entity[] };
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

A PWA usa o pacote em três funcionalidades independentes, sem alterar os
arquivos internos de `src/shared/offline`. Antes de tudo, o app pede um
técnico (login simulado, sem senha): a fila de comandos pertence a quem está
conectado, e a troca de técnico pergunta o que fazer com as escritas do
anterior.

- **Empresas** (`/empresas`): listagem persistida; criação, edição e exclusão
  offline; uma exclusão pendente bloqueia a edição e oferece "Cancelar
  exclusão";
- **Usuários** (`/usuarios`): criação e edição aguardam a API. A exclusão
  confirma a gravação na fila de comandos e pode ser cancelada antes do envio.
  As decisões da integração estão em
  [`src/modules/Users/OFFLINE.md`](./src/modules/Users/OFFLINE.md);
- **Vistorias** (`/vistorias`): o módulo de campo. O técnico começa a vistoria
  de um local, responde o checklist e a conclui sem esperar o servidor. Respostas
  repetidas viram uma só escrita, e o local pode ser corrigido antes do envio ou
  cadastrado ali mesmo, sem conexão. As decisões estão em
  [`src/modules/Inspections/OFFLINE.md`](./src/modules/Inspections/OFFLINE.md).

O cabeçalho reúne as pendências dos fluxos e o botão **Sincronizar**
aciona ambos. A configuração concreta fica em
[`src/shared/lib/query-client.ts`](./src/shared/lib/query-client.ts), incluindo
a política de invalidação por entidade (`meta.invalidates` / `meta.dependsOn`),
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
suítes que espelham as pastas do pacote. Os testes de navegador iniciam a API e o preview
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
      connectivity/     # porta e monitores de conectividade
      storage/          # porta e adaptadores de armazenamento por registro
      commands/         # fila, eventos e estados do comando
      engine/           # registro de handlers e envio FIFO
      integrations/     # integrações React e TanStack
      core/             # OfflineQueryClient, OfflineMutationRegistry (v1)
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
- O motor envia em FIFO estrito, com entrega pelo menos uma vez e
  sincronização em uma aba. Dependências explícitas e resolução de conflitos
  entram em fases posteriores.
- O descarte da v1 mantém a Promise de um `mutateAsync()` em aberto.
  O descarte no motor rejeita a promessa de `send()`.
- Para virar um pacote npm independente, ainda faltam build própria, peer
  dependencies e a remoção da dependência de `import.meta.env.DEV`.

Detalhes em [`LIMITATIONS.md`](./src/shared/offline/docs/LIMITATIONS.md).

## Documentação

- [README do pacote](./src/shared/offline/README.md)
- [Documentação interativa do Offline Query](./Documenta%C3%A7%C3%A3o%20do%20Offline%20Query.html)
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
