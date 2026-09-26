# Integração offline de usuários

Este módulo consome a API pública da infraestrutura offline v1 sem alterar
`src/shared/offline`.

## Cobertura

- a listagem e as opções de empresa usam queries persistidas;
- criação, edição e exclusão usam mutations registradas e habilitadas para
  execução offline;
- a exclusão pendente bloqueia a edição do registro e pode ser descartada;
- criação e edição mostram o estado pausado no formulário;
- no modo manual, o botão global `Sincronizar` inicia a retomada das operações.

## Decisões do módulo

Apenas a exclusão é descartável. Descartar criação ou edição exigiria decidir
como desfazer projeções otimistas e outras consequências de domínio.

O seletor de empresa carrega até 100 empresas usando a query paginada já
existente. Esse valor é suficiente para o protótipo, mas não é uma solução de
busca para cadastros grandes.

## Limitações observadas

### Sem projeção otimista na lista

Criações e edições offline ficam visíveis como pendências no status global e no
formulário, mas a lista preserva o último resultado confirmado pelo servidor.
O registro novo ou alterado aparece depois da sincronização e da invalidação da
query. Resolver isso pertence à feature ou a uma futura camada opcional de
entidades; não exige mudança corretiva no pacote v1.

### Dados necessários antes de ficar offline

Uma abertura totalmente offline só consegue listar usuários e empresas que já
tenham sido carregados e persistidos neste dispositivo. Sem empresas em cache,
o formulário não permite salvar porque não pode validar a referência
`companyId`.

### Ordenação entre operações dependentes

O pacote não define ordem de domínio para sequências como editar e depois
excluir o mesmo usuário. A interface bloqueia novas edições depois de uma
exclusão enfileirada, mas não impede que uma edição já pendente seja seguida por
uma exclusão. Uma política genérica para dependências ou compactação de comandos
deve ser discutida em uma versão futura.

### Validação definitiva pertence à API

O formulário valida formato e campos obrigatórios. Unicidade de e-mail,
autorização, existência da empresa e demais regras continuam sendo decisões da
API. Uma rejeição ocorrida durante a sincronização aparece como falha global;
tratamento e correção detalhados ainda não existem nesta tela.

### Paginação após sincronização

Uma criação pode aparecer em outra página conforme a ordenação do backend. A
invalidação atualiza as páginas observadas, mas não força o novo registro a
aparecer na página que estava aberta durante a criação.

## Observação de build fora do pacote

A build de produção continua emitindo o aviso de que o chunk principal supera
500 kB após minificação. Isso não impede o funcionamento offline e não foi
causado por uma mudança no pacote v1, mas aumenta o custo do primeiro download
do App Shell. Code splitting por rota é uma melhoria da aplicação hospedeira e
deve ser avaliado separadamente.
