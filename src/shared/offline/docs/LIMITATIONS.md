# Limitações e fronteiras

## Motor de comandos

### Entrega pelo menos uma vez

O motor conserva um comando até receber a confirmação e remover o registro.
Se a API aplicar a escrita e a sessão terminar antes da remoção, ou a resposta
se perder, um novo envio pode repetir o efeito. O consumidor pode enviar o ID persistido do comando como chave de
idempotência em servidores que ofereçam deduplicação. Em memória, os comandos duram apenas enquanto a instância
existe. Em `sessionStorage`, sobrevivem ao reload da sessão. IndexedDB e
`localStorage` persistem além da sessão, sujeitos às políticas do navegador.

### Uma aba sincronizando

Use uma única aba para sincronizar. O motor relê cada comando antes de enviar
para diminuir a janela de duplicação. Duas abas ainda podem ler o mesmo
registro e enviá-lo simultaneamente. A coordenação fica para a Fase 10.

### Ordem de envio

No FIFO padrão, uma cabeça parada bloqueia a fila. Em modo por faixas,
cada cabeça bloqueia apenas sua faixa. O motor mantém uma única solicitação
de transporte em curso por instância. O
descarte encerra um `send()` pendente e só é possível antes de iniciar o envio.
A confirmação local devolve o comando e exige uma projeção separada caso a
aplicação queira mostrar seus efeitos na leitura. A Fase 6 trata projeções.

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
