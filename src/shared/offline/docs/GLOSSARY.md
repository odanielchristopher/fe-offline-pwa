# Glossário

Vocabulário usado no código, na documentação e nas discussões do pacote. A
coluna **Onde** indica a v1 ou a fase que introduz o conceito no
[roadmap](./ROADMAP.md).

## Conceitos de offline

| Termo                        | Definição                                                                                                                                     | Onde    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| **App Shell**                | Arquivos estáticos necessários para abrir a interface (HTML, JS, CSS). Guardados pelo Service Worker, não pelo pacote.                        | v1      |
| **Estado de servidor**       | Dados que pertencem à API e são apenas copiados para o cliente. Gerenciado pelo TanStack Query.                                               | v1      |
| **Conectividade**            | Se o dispositivo tem rede. `navigator.onLine` indica apenas isso.                                                                             | v1      |
| **Saúde da API**             | Se a API responde de fato. Um dispositivo online pode ter a API inacessível.                                                                  | Fase 1  |
| **Monitor de conectividade** | Classe que observa e informa se um alvo está `online` ou `offline` (`ConnectivityMonitor` e adaptadores). Ativo apenas enquanto há inscritos. | Fase 1  |
| **Snapshot**                 | Cópia desidratada do cache do TanStack Query, gravada inteira em um registro do IndexedDB.                                                    | v1      |
| **Desidratar / hidratar**    | Converter o cache em dados serializáveis para gravar / reconstruir o cache a partir deles.                                                    | v1      |
| **Pré-carga**                | Baixar com antecedência os dados que o usuário vai precisar offline.                                                                          | Fase 12 |

## Escrita e sincronização

| Termo                         | Definição                                                                                                                                                                                             | Onde         |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| **Mutation pausada**          | Mutation do TanStack que não executou por falta de conexão e aguarda a retomada.                                                                                                                      | v1           |
| **Comando**                   | Intenção de escrita serializável: tipo estável, payload (os dados da operação, como as variáveis de uma mutation) e metadados. Não carrega função nem requisição HTTP, e sobrevive ao reload sozinho. | Fase 2       |
| **Tipo de comando**           | Nome estável que identifica uma operação offline (ex.: `users.delete`). Gravado no armazenamento, por isso não pode mudar entre versões sem migração.                                                 | Fase 2       |
| **Declaração**                | Ato de definir uma operação offline pela instância do motor ou de um adaptador. Declarar já registra o handler.                                                                                       | Fase 2       |
| **Estratégia de envio**       | Como a fila chega ao servidor: um comando por chamada à API da aplicação (padrão) ou em lote.                                                                                                         | Fase 3       |
| **Gatilho de sincronização**  | Quando a fila é enviada: reconexão, intervalo ou comando manual. Escolhido na configuração.                                                                                                           | Fase 3       |
| **Posição**                   | Número de entrada do comando (`sequence`), único na fila inteira. Permite comparar comandos de faixas diferentes.                                                                                     | Fase 2       |
| **Faixa**                     | Etiqueta que agrupa comandos da mesma fila em ordem de criação, derivado do assunto ou de um seletor próprio. Em modo por faixas, cada cabeça parada bloqueia apenas seu grupo.                       | Fase 3       |
| **Cabeça da faixa**           | Primeiro comando de uma faixa, o único que pode ser enviado. Os demais aparecem como `queued`, atrás dele.                                                                                            | Fase 3       |
| **Faixa padrão**              | Faixa dos comandos sem assunto nem seletor de faixa, em modo por faixas. É uma faixa FIFO como as outras. No FIFO global, toda a fila é uma única faixa.                                              | Fase 3       |
| **Pausa**                     | Estado em que o motor não inicia novos envios, sem mudar a conectividade real. Vem de uma `SyncPauseSource`, como a `SyncPause` do DevTools.                                                          | Fase 4       |
| **Aguardando handler**        | Estado de um comando restaurado cujo tipo ainda não foi declarado nesta sessão (estratégia `missingHandler: 'wait'`).                                                                                 | Fase 2       |
| **Versão do payload**         | Número do formato do payload de um tipo, gravado em cada comando. Sem declaração, é 1.                                                                                                                | Fase 5       |
| **Migração**                  | Conversão de um payload gravado em versão anterior para a versão atual do tipo, feita pelo motor ao declarar o tipo.                                                                                  | Fase 5       |
| **Registro antecipado**       | Importar no boot a declaração de um tipo para enviá-lo sem abrir a tela correspondente.                                                                                                               | Fase 2       |
| **Comando órfão**             | Comando de um tipo que não existe mais na versão atual da aplicação; nunca terá handler. Tratado por `retiredTypes`.                                                                                  | Fase 2       |
| **Fila de comandos (outbox)** | Lista durável de comandos ainda não confirmados pelo servidor, gravada um registro por comando.                                                                                                       | Fase 2       |
| **Handler**                   | Função `execute(payload)` que executa um tipo de comando contra a API.                                                                                                                                | Fase 2       |
| **Sincronização**             | Enviar a fila ao servidor (push) e, quando houver, trazer as mudanças do servidor (pull).                                                                                                             | v1 / Fase 3  |
| **Confirmação server**        | A mutation só termina quando o comando recebe o resultado ou erro da API.                                                                                                                             | Fase 2       |
| **Confirmação local**         | A mutation termina após gravar o comando. A resposta da API chega por um evento.                                                                                                                      | Fase 2       |
| **FIFO estrito**              | Os comandos saem pela sequência de entrada. Um comando bloqueado na cabeça impede o envio dos seguintes.                                                                                              | Fase 2       |
| **Retomada**                  | Reexecução de mutations pausadas, automática ou por `sync()`.                                                                                                                                         | v1           |
| **Descarte**                  | Remoção explícita de uma operação pendente autorizada, gravada antes de a operação retornar.                                                                                                          | v1           |
| **Falha permanente**          | Erro que não se resolve tentando de novo (validação, permissão). Precisa de decisão da interface.                                                                                                     | Fase 3       |
| **Backoff**                   | Prazo crescente entre falhas transitórias, gravado no registro para sobreviver ao reload.                                                                                                             | Fase 3       |
| **Idempotência**              | Garantia de que reenviar o mesmo comando não duplica o efeito no servidor; normalmente por uma chave enviada junto ([receita](./IDEMPOTENCY.md)).                                                     | Fase 3       |
| **ID temporário**             | Identificador criado no cliente para um item ainda não salvo no servidor.                                                                                                                             | Fase 7       |
| **ID do servidor**            | Identificador definitivo de um registro, lido da resposta por `serverId` e guardado com o ID temporário correspondente.                                                                               | Fase 7       |
| **Dependência**               | Relação declarada no tipo: o comando cita outro registro e, por faixas, espera as escritas dele que já estavam na fila.                                                                               | Fase 7       |
| **Projeção otimista**         | Aplicar o efeito de um comando pendente sobre o cache de leitura, para a interface mostrá-lo antes do envio.                                                                                          | Fase 8       |
| **Conflito**                  | Quando o dado no servidor mudou desde que o comando foi criado e os dois não podem ser combinados automaticamente.                                                                                    | Fase 13      |
| **Assunto**                   | Entidade que um comando altera (ex.: o usuário 42). Permite consultar e descartar pendências de um registro e derivar a faixa.                                                                        | Fase 6       |
| **Edição**                    | Troca do payload inteiro de um comando que ainda está na fila. Depois de uma tentativa, o comando recebe um ID novo.                                                                                  | Fase 6       |
| **Compactação**               | Juntar comandos ainda não enviados do mesmo assunto em um só, por uma regra declarada no tipo.                                                                                                        | Fase 6       |
| **Dono da fila**              | Usuário a quem a fila pertence. Cada dono tem a sua coleção de comandos, e só o atual é visto e enviado.                                                                                              | Fase 5       |
| **Passagem**                  | Uma execução do envio, do início até não restar trabalho pronto. Termina com um relatório.                                                                                                            | Fase 5       |
| **Validade**                  | Idade máxima de um comando na fila, com a ação a tomar quando ela vence.                                                                                                                              | Fase 5       |
| **Receita mínima**            | Menor configuração de um CRUD simples, fixada por teste e mantida entre as fases.                                                                                                                     | Princípio 10 |

## Organização do pacote

| Termo                          | Definição                                                                                                             | Onde      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- | --------- |
| **Núcleo**                     | Parte do pacote sem dependências de terceiros: fila, sincronização, estratégias, eventos e portas.                    | Fase 1    |
| **Adaptador de plataforma**    | Implementação de uma porta com APIs nativas (IndexedDB, Web Storage, `navigator`). Pode acompanhar o núcleo.          | Fase 1    |
| **Adaptador de integração**    | Ponte entre o núcleo e uma biblioteca, como TanStack Query ou React, que entra como _peer dependency_.                | Fase 1    |
| **Garantias do armazenamento** | O que um adaptador de armazenamento oferece (durabilidade, transações); o adaptador declara as garantias que oferece. | Fase 2    |
| **Removibilidade**             | Capacidade de retirar o pacote de uma aplicação com trabalho delimitado, sem reescrever o código de negócio.          | Princípio |

## Padrões de projeto

| Termo                     | Definição no pacote                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Fachada (Facade)**      | Classe que compõe e expõe o conjunto, como `OfflineQueryClient` na v1 e `OfflineEngine` na fila de comandos. |
| **Porta (Port)**          | Classe abstrata que define um contrato de infraestrutura, como `OfflinePersister`.                           |
| **Adaptador (Adapter)**   | Implementação concreta de uma porta, como `IndexedDbPersister`.                                              |
| **Estratégia (Strategy)** | Política trocável por configuração, como os modos `all`, `explicit` e `custom`.                              |
| **Registro (Registry)**   | Mapa de chave para comportamento, como `OfflineMutationRegistry` (chave → `mutationFn`).                     |
| **Hook headless**         | Hook React que expõe estado e ações sem impor componente, texto ou estilo.                                   |
