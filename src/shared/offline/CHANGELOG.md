# Changelog

Mudanças relevantes do pacote `src/shared/offline`. Formato inspirado em
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/); as versões
seguirão [SemVer](https://semver.org/lang/pt-BR/) quando o pacote for publicado
(Fase 11 do [roadmap](./docs/ROADMAP.md)).

## [Não publicado]

### Adicionado

- Princípios, roadmap, glossário, registro de decisões (ADRs 0001 a 0004) e
  `AGENTS.md` para quem continuar o desenvolvimento (Fase 0).
- Opção `mutations.onSuccess(mutation, client)` em `OfflineQueryClient`, para a
  aplicação definir a política pós-sucesso, como invalidar queries.
- Tipos `OfflineQueryMeta` e `OfflineMutationMeta`, para a aplicação compor o
  `Register` do TanStack Query.

### Alterado

- O pacote não lê mais `meta.invalidates` nem `meta.entities`; a invalidação
  por entidade passou para a aplicação.

### Corrigido

- A estratégia `custom` persistia queries que não estavam em `success`.

## [1.0.0] — v1 do source package

- `OfflineQueryClient` com estratégias `all`, `explicit` e `custom` para
  queries e mutations, sincronização automática ou manual e descarte seguro.
- `OfflineMutationRegistry` para restaurar `mutationFn` após o reload.
- Porta `OfflinePersister` e adaptador `IndexedDbPersister` com snapshot único,
  throttle e `flush()`.
- Hooks `useOfflineStatus`, `useQueuedMutations` e `useIsMutationQueued`.
