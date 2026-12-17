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
- A fila envia na ordem de criação. Uma falha definitiva que permanece na
  cabeça bloqueia comandos posteriores. A interface exibe o total de falhas
  e oferece descarte para exclusões. Correção de falhas de criação e edição
  pela interface fica para fases posteriores.
- Unicidade de e-mail, autorização e existência da empresa são verificadas
  pela API. A falha definitiva da primeira tentativa de um formulário que
  ainda aguarda o servidor volta para o próprio formulário.
