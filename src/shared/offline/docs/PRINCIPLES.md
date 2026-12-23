# Princípios

Este documento define **o que** o pacote quer ser e **como** decisões futuras
devem ser julgadas. Ele vale mais que qualquer esboço de API: quando uma
proposta conflitar com um princípio, mude a proposta ou registre uma ADR que
altere o princípio.

## Propósito

Oferecer um motor offline genérico para aplicações web: registrar escritas
feitas sem conexão, mostrá-las enquanto pendentes, enviá-las quando possível e
manter disponíveis os dados já obtidos. O objetivo é reduzir o tempo de
construção de um sistema offline sem prender a aplicação ao pacote, a uma
biblioteca de terceiros ou a um tipo de armazenamento.

## Promessa central

> Tornar uma aplicação resistente à falta de conexão sem mudar a forma como ela
> é escrita, e sem tornar o pacote uma parte que não possa ser removida.

O desenvolvedor continua usando as ferramentas do dia a dia do jeito delas. O
pacote acrescenta comportamento offline por meio de declarações pequenas e
explícitas.

## Princípios

### 1. Núcleo sem dependências

O núcleo não depende de nenhuma biblioteca de terceiros: nem TanStack Query, nem
React, nem um banco local. Ele usa apenas APIs da plataforma, e somente por
meio de portas, para continuar portátil (ver
[ADR-0003](./adr/0003-nucleo-sem-dependencias.md)).

Integrações com bibliotecas existem como **adaptadores** opcionais, que dependem
do núcleo e nunca o contrário.

### 2. Modelo mental nativo

Um adaptador deve parecer a ferramenta que ele integra. Quem usa TanStack Query
continua escrevendo `mutationOptions` e `useMutation`; quem usa outra
biblioteca segue o padrão dela. O pacote não cria uma API universal que esconda
o que a ferramenta já oferece.

### 3. Declarativo, sem repetição

Cada coisa é declarada uma vez, no lugar onde o desenvolvedor já a declara.

- Declarar uma operação offline **é** registrá-la: não existe uma segunda lista
  para manter em sincronia.
- Configurações têm padrões sensatos e documentados; só o que é decisão da
  aplicação precisa ser informado.
- O mínimo obrigatório é explícito e proposital: o nome estável de cada tipo de
  comando (ele é gravado no armazenamento) e a escolha do armazenamento.

### 4. Transparência

O desenvolvedor deve conseguir entender e acompanhar o que acontece por baixo.

- O ciclo de vida de um comando é uma máquina de estados documentada.
- Cada transição pode ser observada por eventos, e a fila pode ser inspecionada
  a qualquer momento.
- Quando sincronizar é uma estratégia escolhida na configuração, nunca uma regra
  escondida.
- Em desenvolvimento, avisos e uma ferramenta de inspeção mostram a fila, os
  comandos parados e o motivo, como o DevTools do TanStack faz com o cache.
- O pacote **não altera o ciclo de vida** das bibliotecas que integra: não
  sobrescreve métodos, não intercepta o cliente HTTP e não responde requisições
  no lugar do servidor.

### 5. Customização por contratos

Pontos que variam entre aplicações são portas ou estratégias, com implementações
padrão substituíveis:

- **armazenamento:** memória, `sessionStorage`/`localStorage`, IndexedDB ou um
  banco local fornecido pela aplicação;
- **conectividade:** estado do navegador ou verificação de saúde da API;
- **envio:** um comando por chamada à API existente (padrão) ou em lote;
- **seleção e gatilhos:** os modos `all`, `explicit` e `custom` e os gatilhos de
  sincronização.

No começo, nem todo armazenamento precisa ser suportado. O que não se aceita é
o pacote depender de um único tipo. Cada adaptador declara as garantias que
oferece (durabilidade, transações) e a documentação diz o que cada escolha perde.

### 6. Removível

Se a aplicação deixar de precisar de offline, remover o pacote deve exigir
trabalho delimitado, não uma reescrita. As operações continuam sendo as funções
e chamadas normais da aplicação; o que se perde é a fila, não o código de
negócio.

### 7. Adoção progressiva

O pacote pode entrar em uma aplicação existente uma funcionalidade por vez. A
própria evolução segue a mesma regra: a v1 continua funcionando enquanto as
partes novas são adotadas.

### 8. Classes com responsabilidade única

Componentes são classes com uma responsabilidade cada, dependências pelo
construtor e hooks como adaptadores finos (ver
[ADR-0002](./adr/0002-componentes-em-classes.md)).

### 9. Evidência em vez de promessa

Comportamento offline é afirmado com testes, incluindo cenários de navegador
reais. Custos, como o de gravação, são medidos antes de virar argumento.

### 10. Simples por padrão

O pacote serve tanto a um CRUD simples quanto a uma aplicação de campo, e o
caso simples não paga pela complexidade do outro.

- Toda capacidade nova é uma estratégia opcional, desligada por padrão.
- A **receita mínima** (armazenamento, declaração de um tipo e o adaptador da
  biblioteca usada) é fixada por um teste e não cresce entre as fases.
- Uma opção só existe se a aplicação de referência precisa dela. Duas opções
  que expressam a mesma escolha viram uma só.

## Decisões de direção

Escolhas que orientam o desenho das próximas fases:

| Tema               | Decisão                                                                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unidade da fila    | **Comando semântico:** um tipo estável e o payload da operação (por exemplo, as variáveis de uma mutation). Nunca uma requisição HTTP crua.                                                      |
| Envio ao servidor  | **Endpoints da própria aplicação**, um comando por chamada, sem exigir nada do backend. Envio em lote é uma estratégia opcional, adicionada depois.                                              |
| Leitura offline    | **Respostas já obtidas + projeção da fila sobre elas.** Pré-carga explícita de conjuntos de dados vem em uma fase posterior, sobre o mesmo armazenamento.                                        |
| Caminho da escrita | **Toda escrita passa pela fila**, mesmo online, e sai pelo mesmo motor ([ADR-0009](./adr/0009-toda-escrita-passa-pela-fila.md)).                                                                 |
| Plataforma         | **Web primeiro, núcleo portátil:** APIs do navegador só entram por portas. A partir da Fase 5, o núcleo compila sem os tipos do DOM, e React Native fica possível por adaptadores de plataforma. |

## Lições de soluções anteriores

Uma solução offline construída antes, em um sistema real, funcionou, mas
mostrou problemas que este pacote deve evitar por desenho:

- **Fila de requisições HTTP cruas:** a forma do corpo, os headers e a ordem dos
  interceptadores passaram a importar, gerando falhas difíceis de reproduzir.
- **Respostas falsas no lugar do servidor:** chamadores que liam a resposta de
  uma escrita enfileirada recebiam dados que não existiam.
- **Várias fontes de estado reconciliadas à mão:** cache em memória, cópia
  baixada e fila divergiam; as sobreposições precisaram reimplementar regras do
  servidor.
- **Regras de domínio dentro do mecanismo genérico:** cada caso especial entrou
  no núcleo de envio e fila, que deixou de ser reutilizável.
- **Ausências:** troca de IDs temporários, retentativas automáticas,
  coordenação entre abas e testes de ponta a ponta da fila.

Também deixou ideias que valem como funcionalidades genéricas: resultado por
operação (aplicada, conflito, erro), idempotência por identificador da
operação, envio de anexos em duas fases, pré-carga paginada com estimativa de
espaço, validade dos dados baixados e limpeza ao trocar de usuário.

## Fora do escopo

- Ser um banco de dados local com replicação.
- Definir regras de conflito do domínio: o pacote oferece o mecanismo; a
  aplicação decide a regra.
- Interceptar requisições ou responder no lugar do servidor.
- Esconder as diferenças entre armazenamentos ou bibliotecas integradas.

## Dívidas conhecidas da v1

A v1 foi escrita antes destes princípios e viola alguns deles:

- depende diretamente de TanStack Query e React (princípio 1);
- no modo manual, sobrescreve `queryClient.resumePausedMutations` para impedir
  a retomada automática (princípio 4);
- exige declarar cada mutation offline duas vezes, na definição e no registry
  (princípio 3);
- só oferece IndexedDB como armazenamento pronto (princípio 5).

Essas dívidas são resolvidas pelas fases do [roadmap](./ROADMAP.md), não por
correções pontuais na v1.
