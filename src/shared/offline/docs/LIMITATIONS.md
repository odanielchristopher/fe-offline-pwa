# Limitações e fronteiras

## Motor de comandos

### Entrega pelo menos uma vez

O motor conserva um comando até receber a confirmação e remover o registro.
Se a API aplicar a escrita e a sessão terminar antes da remoção, ou a resposta
se perder, um novo envio pode repetir o efeito. O consumidor pode enviar o ID persistido do comando como chave de
idempotência; a [receita do servidor](./IDEMPOTENCY.md) mostra como evitar a
duplicação. Em memória, os comandos duram apenas enquanto a instância
existe. Em `sessionStorage`, sobrevivem ao reload da sessão. IndexedDB e
`localStorage` persistem além da sessão, sujeitos às políticas do navegador.

O motor grava a tentativa antes de enviar, então `attempts` maior que zero sem
uma recusa em `lastError` indica que o servidor pode ter aplicado o comando.
Cada envio custa essa gravação a mais, inclusive online. Em comandos gravados
antes dessa mudança, `attempts: 0` ainda pode esconder um envio interrompido.

### Editar uma criação cuja resposta se perdeu

Editar um comando que já teve tentativa gera um ID novo. Se era uma criação e o
servidor a aplicou sem o aparelho saber, o comando editado pode criar um segundo
registro. O motor não sabe quais tipos criam registros e não bloqueia a edição.
A aplicação evita a duplicação de duas formas: reenviar antes de alterar, ou
gerar o ID do registro no aparelho, se a API aceitar
([detalhes](./IDEMPOTENCY.md#criação-editada-depois-de-uma-resposta-perdida)).

### Uma aba sincronizando

Use uma única aba para sincronizar. O motor relê cada comando antes de enviar
para diminuir a janela de duplicação. Duas abas ainda podem ler o mesmo
registro e enviá-lo simultaneamente. A coordenação fica para a Fase 14.

### Ordem de envio

No FIFO padrão, uma cabeça parada bloqueia a fila. Em modo por faixas,
cada cabeça bloqueia apenas sua faixa. O motor mantém uma única solicitação
de transporte em curso por instância. O
descarte encerra um `send()` pendente e só é possível antes de iniciar o envio.
A confirmação local devolve o comando e exige uma projeção separada caso a
aplicação queira mostrar seus efeitos na leitura. A Fase 8 trata projeções.

### Dono da fila e dados no aparelho

Com `keep`, os comandos de um dono que saiu continuam no aparelho, numa coleção
separada. O motor nunca os mostra nem os envia com outro dono, mas quem tem
acesso às ferramentas do navegador consegue lê-los. Os dados não são
criptografados: no navegador, a chave ficaria no mesmo JavaScript que os lê.

Até a Fase 8, o cache de leitura não é separado por dono. Os dados lidos pelo
usuário anterior continuam no cache depois da troca, mesmo com `clear`. Limpe o
cache na aplicação ao trocar de dono.

As mutations pausadas da v1 também não conhecem o dono. Uma escrita da v1
feita por um usuário continua na fila depois da troca e é enviada com a sessão
do próximo. Use o motor de comandos nas telas de quem divide o aparelho.

`clearOwner` do dono atual abandona os envios em curso, mas não desfaz uma
requisição que já chegou ao servidor.

### Correspondência de IDs no aparelho

A correspondência entre ID temporário e ID do servidor não tem prazo, porque uma tela
pode usar o temporário muito depois do envio. Sem a opção `owner`, ela fica no aparelho
até a aplicação limpar o armazenamento.

### ID temporário sem declaração

O motor não distingue um ID temporário de um real. Se o tipo que cria o registro não
declara `serverId`, o servidor recebe o temporário sem aviso. No FIFO global, isso também acontece com um
comando editado para citar um registro criado depois dele, se o tipo não declara
`dependsOn`.

No modo por faixas, o envio também falha quando o ID citado já é o do servidor, se o
registro tem na fila um comando de um tipo com `serverId` e falta o `dependsOn`. A
mensagem do erro explica os dois casos. Declare em `dependsOn` todo registro que o
handler converte.

### Registro cujo ID se perdeu

O motor marca os comandos que estavam na fila quando o ID se perdeu, mas não guarda que ele
se perdeu. Um comando novo que cite o mesmo ID temporário é enviado com ele. A aplicação
deve deixar de oferecer um registro cuja criação foi descartada.

### Validade pelo relógio do aparelho

A idade de um comando conta a partir de `createdAt`, gravado com o relógio do
aparelho quando o conteúdo é escrito ou editado. Um relógio adiantado ou atrasado antecipa ou atrasa o vencimento, e
o pacote não tenta corrigir. Escolha uma validade com folga para essa
diferença.

## Ferramentas de desenvolvimento

O histórico começa em `start()`, conserva até 200 transições observadas e
reinicia no reload. Ele registra metadados, entre eles o ID do servidor de cada
registro criado no aparelho. O painel mostra o payload só no
detalhe de um comando da fila, nunca no histórico nem na tabela do
armazenamento. A avaliação da fila e a leitura do armazenamento ocorrem em
momentos distintos e podem refletir diferentes estágios de um envio.

A pausa dura enquanto a instância existe. Um envio iniciado pode terminar,
e uma falha em curso continua sujeita à conectividade real. Reenviar pelo
painel no modo manual envia só o comando reaberto; os seguintes da faixa saem
no próximo "Sincronizar agora". A inspeção trata somente o motor de comandos.

O painel usa Tailwind com prefixo `oq:` e tema próprio, sem o preflight
([ADR-0008](./adr/0008-estilo-do-devtools-com-tailwind-isolado.md)). Em
desenvolvimento a página carrega duas instâncias de Tailwind. Estilos sem
camada da aplicação, como um seletor global de `button`, ainda vencem o reset
mínimo do painel. O gatilho é fixo num canto da tela e pode cobrir conteúdo
da aplicação; use `position` e `offset` para movê-lo. Na demonstração ele fica
no canto inferior esquerdo, longe da folha de edição de Usuários.

Para testar o painel num celular, suba o Vite com `pnpm start:dev --host` e
abra o endereço da rede local. O painel ocupa a tela inteira abaixo de 480 px.

## V1 e conectividade compartilhada

### Snapshot único

Queries e mutations desidratadas são armazenadas em um registro. Uma pequena
mudança regrava o snapshot completo. O teste de carga demonstra crescimento
aproximadamente linear; seus números não são limites universais.

### `mutateAsync()` e descarte

Remover uma mutation pausada do `MutationCache` não resolve nem rejeita a
Promise já retornada por `mutateAsync()`. Operações descartáveis devem preferir
`mutate()` e observar a fila pelos hooks.

### Online não significa API saudável

Sem configuração, a conectividade segue `navigator.onLine` e o `onlineManager`,
e uma API fora do ar não vira modo offline. Com `HealthCheckConnectivity` e
`TanStackConnectivityBridge`, a API só conta como online quando responde.

A detecção continua por amostragem: uma queda entre duas verificações só é
percebida na próxima (padrão de 30 s), na volta da rede ou em uma chamada a
`check()`. Falhas das próprias requisições da aplicação ainda não alimentam o
monitor.

### Ordenação de domínio

O pacote serializa sync e descarte, mas não atribui `scope` às mutations.
Sequências dependentes, como editar e excluir a mesma entidade, precisam de
estratégia definida pela feature.

### Multiaba

Não existe coordenação própria entre abas. IndexedDB é compartilhado, mas
estado em memória, eventos de sync e descarte pertencem a cada `QueryClient`.

### Rollback

O descarte não executa `onError`, `onSettled` ou rollback otimista. Essas
ações dependem do domínio e continuam sob responsabilidade do consumidor.

## Responsabilidade da interface

O pacote não define:

- linguagem visual;
- textos e acessibilidade do produto;
- confirmação antes de enfileirar ou descartar;
- bloqueio de edição;
- toasts e banners;
- resolução de conflitos;
- visualização de falhas permanentes.

Ele expõe status e operações headless para que a aplicação implemente essas
decisões.

## Estado atual de empacotamento

O diretório possui fronteira e API de pacote, porém ainda é um source package,
não um artefato npm independente.

Antes de publicar separadamente, será necessário:

1. criar build ESM e declarações `.d.ts`;
2. declarar React e TanStack Query como peer dependencies;
3. remover ou abstrair a dependência de `import.meta.env.DEV`;
4. (parcial) os tipos `OfflineQueryMeta` e `OfflineMutationMeta` já são do
   pacote; falta decidir como distribuir o module augmentation de `Register`;
5. (concluído) a biblioteca não depende mais de `Entity`, `meta.invalidates` nem `meta.entities`; a invalidação é política da aplicação via `mutations.onSuccess`;
6. definir exports, versionamento semântico, licença e política de suporte;
7. validar SSR e ambientes sem IndexedDB quando fizerem parte do escopo.

Esses itens são impossibilidades de extração atual, não bugs do MVP utilizado
dentro deste projeto.

## Quando alterar o pacote

Reabra o contrato somente diante de:

- bug reproduzível;
- comportamento diferente da documentação;
- necessidade genérica comprovada em mais de uma feature ou projeto;
- impossibilidade de implementar um requisito no consumidor;
- limite de armazenamento ou desempenho demonstrado por medição.

Decisões específicas de uma tela ou domínio não justificam ampliar a API.
