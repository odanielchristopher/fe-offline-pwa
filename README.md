# Sistema de fidelização

Teste simples em React e TypeScript com listagens paginadas de usuários e empresas. A interface usa shadcn, React Query e uma API local com `json-server`.

## Como executar

Instale as dependências com `pnpm install`. Depois, inicie a API e a aplicação em terminais separados:

```bash
pnpm start:api
pnpm start:dev
```

A aplicação estará em `http://localhost:3000` e a API em `http://localhost:3001`.

## Rotas

- `/usuarios`: listagem paginada de usuários.
- `/empresas`: listagem paginada de empresas.
- `GET /users?_embed=company&_page=1&_per_page=8`: usuários paginados com suas empresas relacionadas.
- `GET /companies?_page=1&_per_page=8`: recurso paginado de empresas.

O módulo de usuários também demonstra criação, edição e exclusão offline usando
somente a API pública v1 do source package. As decisões e limitações específicas
da feature estão documentadas em
[`src/modules/Users/OFFLINE.md`](./src/modules/Users/OFFLINE.md).

## Relacionamentos

Cada usuário armazena apenas `companyId`. O parâmetro `_embed=company` faz o `json-server` incluir os dados atuais da empresa na resposta, evitando informações duplicadas no banco local.

## Offline e PWA

A infraestrutura reutilizável fica em `src/shared/offline` e possui somente quatro classes:

A documentação própria do source package começa em
[`src/shared/offline/README.md`](./src/shared/offline/README.md).

- `OfflineQueryClient`: configura o `QueryClient`, as políticas de persistência e a sincronização;
- `OfflinePersister`: porta compatível com o contrato público `Persister` do TanStack;
- `IndexedDbPersister`: persistência padrão, substituível por outro adapter;
- `OfflineMutationRegistry`: liga `mutationKey` a `mutationFn` antes da restauração.

Queries optam pela persistência com `meta.offline.persist`. Mutations reutilizam uma definição criada por `mutationOptions()`, optam pelo modo offline com `meta.offline.enabled` e precisam estar registradas. A configuração local sempre prevalece sobre a estratégia global.

O Service Worker mantém apenas o App Shell e recursos estáticos. O estado da API é responsabilidade do TanStack Query e do persister IndexedDB. Quando existe uma nova versão do Service Worker, a aplicação pede confirmação antes de atualizar e recarregar.

O estado inicial de conectividade usa `navigator.onLine` antes da restauração. Um consumidor pode fornecer `connectivity.getInitialOnlineState` quando possuir outra fonte inicial. Semânticas contínuas mais específicas — por exemplo, considerar um health check da API — devem configurar o `onlineManager` público do TanStack; a infraestrutura não converte automaticamente falhas HTTP em estado offline.

No modo `automatic`, mutations pausadas são retomadas na restauração e nos eventos nativos de reconexão/foco. No modo `manual`, esses gatilhos implícitos são bloqueados e somente `offlineQueryClient.sync()` retoma as mutations. O persister agrupa snapshots produzidos em rajada por 1 segundo e serializa as operações no IndexedDB, evitando gravações redundantes e inversão da ordem dos snapshots.

### Integração headless com a interface

O hook `useOfflineStatus()` projeta o estado já mantido pelo TanStack Query para a interface, sem criar Context ou store paralelo:

```tsx
const status = useOfflineStatus(offlineQueryClient);

status.isOnline;
status.isRestoring;
status.queuedMutationCount;
status.inFlightMutationCount;
status.failedMutationCount;
status.hasPendingMutations;
status.syncMode;
status.canSync;
status.sync();
```

O pacote determina fatos genéricos, como conectividade, quantidade de mutations pausadas e disponibilidade do sync manual. A aplicação consumidora continua responsável por texto, cores, banners, toasts, confirmação, optimistic updates e regras de conflito.

`src/shared/components/app/offline-status.tsx` demonstra o consumo global do hook no cabeçalho da aplicação. O formulário de empresas demonstra o uso local de `isPaused`: informa que a alteração foi guardada, libera o fechamento do formulário e mantém a mutation pendente para sincronização. Outras features podem combinar `isPaused`, `isPending` e `error` retornados por `useMutation()` conforme suas regras de produto.

Para regras relacionadas a uma operação ou entidade específica, os seletores reativos consultam diretamente o `MutationCache`:

```tsx
const queuedDeletions = useQueuedMutations<unknown, Error, string>(
  offlineQueryClient,
  {
    exact: true,
    mutationKey: deleteCompanyMutationOptions.mutationKey,
  },
);

const isCompanyDeletionQueued = useIsMutationQueued<unknown, Error, string>(
  offlineQueryClient,
  {
    exact: true,
    mutationKey: deleteCompanyMutationOptions.mutationKey,
    predicate: (mutation) => mutation.state.variables === company.id,
  },
);
```

`useQueuedMutations()` devolve somente mutations `pending`, pausadas e habilitadas pela política offline. `useIsMutationQueued()` oferece a mesma filtragem como booleano. A aplicação decide se esse fato bloqueia edição, mostra um aviso ou altera outra parte da experiência. A tabela de empresas demonstra a primeira opção ao identificar exclusões pendentes pelas variáveis da mutation.

### Descarte de operações pendentes

O pacote permite descartar somente uma mutation pausada, registrada, habilitada
para offline e autorizada explicitamente com
`meta.offline.discardable: true`. Essa opção é uma decisão do projeto, porque
somente ele conhece as consequências de abandonar cada operação:

```tsx
const deleteCompanyMutationOptions = mutationOptions({
  mutationKey: ['companies', 'delete'],
  mutationFn: deleteCompany,
  networkMode: 'online',
  meta: {
    offline: { discardable: true, enabled: true },
  },
});

const result = await offlineQueryClient.discardQueuedMutations({
  exact: true,
  mutationKey: deleteCompanyMutationOptions.mutationKey,
  predicate: (mutation) => mutation.state.variables === company.id,
});
```

O resultado informa quais mutations foram descartadas e quais foram rejeitadas,
com os motivos `already-running`, `not-paused`, `not-offline-enabled` ou
`not-discardable`. Ao descartar, o pacote remove a mutation do
`MutationCache` e força a gravação do novo snapshot no IndexedDB antes de
resolver a Promise. Sincronização e descarte passam pela mesma fila interna
para não disputar a mesma mutation.

O pacote não executa rollback, não chama callbacks da mutation e não decide a
mensagem ou o estado visual. A tabela de empresas demonstra o consumo: uma
exclusão pendente bloqueia a edição e troca o botão de excluir por “Cancelar
exclusão”. Após o descarte, a aplicação chama `reset()` no observer local.

Evite depender da resolução de uma Promise retornada por `mutateAsync()` para
uma operação que poderá ser descartada: remover uma mutation pausada do cache
não resolve nem rejeita essa Promise interna do TanStack Query. Para esse fluxo,
prefira `mutate()` e observe a fila pelos seletores reativos.

## Qualidade

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

Os testes unitários ficam separados em
`src/shared/offline/tests/{adapters,core,react}`. O cenário Chromium fica em
`tests/browser/offline-discard.spec.ts`. O Playwright inicia e encerra a API e
o preview da build automaticamente:

```bash
pnpm test:browser
```

O teste de carga em `tests/performance/offline-snapshot-load.spec.ts` usa o
IndexedDB real do Chromium para medir o custo do registro único com três volumes
de queries e mutations. Ele imprime tamanho aproximado, tempo de gravação,
leitura e dez sobrescritas completas:

```bash
pnpm test:load
```

Os tempos servem para comparação no mesmo computador ou ambiente de CI, não como
limites universais. O teste cobre o custo de armazenamento e structured clone
do snapshot já desidratado; ele não isola o custo de `dehydrate()`, renderização
React, rede ou execução das próprias mutations.
