# Integração offline de Usuários

A listagem de usuários e as opções de empresa usam queries persistidas no
snapshot do TanStack. As três escritas passam pela fila do `OfflineEngine`
via `TanStackOfflineAdapter`. Cada comando fica num registro do banco
`sistema-fidelizacao-commands`.

- **Criar e editar** aguardam o servidor. O formulário exibe a pendência
  depois da gravação local e pode ser fechado enquanto ela aguarda envio.
- **Excluir** confirma a gravação no dispositivo. A lista mostra
  **Exclusão pendente**, bloqueia a edição do usuário e permite cancelar pelo
  ID do comando. Durante o envio, a exclusão está em andamento.
- **Sincronizar** envia manualmente a fila e as mutations de Empresas. Uma
  escrita online que chega a uma fila vazia pode ser enviada imediatamente.
- O resultado do servidor invalida queries pela entidade `USER`. Se a
  mutation aguarda a resposta, o `onSuccess` global do `MutationCache` aplica
  `meta.invalidates`. Para exclusões e comandos restaurados, o adaptador
  chama a mesma política pela conclusão em segundo plano.

## Limites da demonstração

- Criações e edições aparecem na lista após a confirmação da API e a
  invalidação da query. A lista preserva a página selecionada.
- O seletor de empresas carrega até 100 registros com a query paginada
  existente. O usuário precisa carregar esses dados antes de usar o
  formulário offline.
- Edição e exclusão declaram o usuário como assunto do comando, e a faixa vem
  dele. Uma criação ainda não tem ID de usuário, então usa o `commandId` e
  fica numa faixa própria. Uma falha bloqueia apenas os comandos da sua faixa.
- A lista de falhas oferece **Tentar novamente** e **Descartar**. A primeira
  ação inicia um novo ciclo de tentativas e solicita a sincronização. O
  botão **Sincronizar** respeita o prazo do backoff.
- A validação na primeira tentativa aguardada retorna ao formulário e
  libera a faixa. Conflitos e demais falhas terminais ficam na lista para
  decisão do usuário. O json-server usa envio unitário. O lote é exercitado
  com um transporte de teste.
- Cada escrita envia `Idempotency-Key` com o ID do comando. A API de
  demonstração devolve o resultado guardado quando a chave se repete, e um
  `409` de chave em andamento é tratado como falha transitória
  ([receita](../../shared/offline/docs/IDEMPOTENCY.md#demonstração)).
