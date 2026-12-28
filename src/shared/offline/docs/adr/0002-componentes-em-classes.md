# 0002 — Componentes em classes com responsabilidade única

- **Status:** Aceita
- **Data:** 2026-12-05
- **Complementada por:** [ADR-0014](./0014-componentes-do-painel-com-controller.md),
  que organiza os componentes do painel React em regras, controller e
  apresentação.

## Contexto

Uma solução offline anterior foi escrita em estilo funcional, com funções e estado
espalhados por módulos. Com o crescimento, as fronteiras entre responsabilidades
ficaram difíceis de enxergar e o código acoplou-se ao domínio.

A v1 deste pacote já usa classes (`OfflineQueryClient`,
`OfflineMutationRegistry`, `OfflinePersister`, `IndexedDbPersister`), e esse
formato tornou explícitos os pontos de extensão: portas, adaptadores,
estratégias e registros.

O projeto compila com `erasableSyntaxOnly` e `verbatimModuleSyntax`, que
restringem parte da sintaxe de classes do TypeScript.

## Decisão

O núcleo do pacote é composto por **classes com uma responsabilidade cada**.

- Cada classe tem nome, responsabilidade e colaboradores definidos antes do
  código; a responsabilidade cabe em uma frase.
- Dependências entram pelo construtor, por composição. Herança só para
  implementar uma porta (classe abstrata).
- Portas são classes abstratas; adaptadores as estendem.
- O pacote não cria instâncias globais: a aplicação hospedeira monta os objetos
  e os entrega à fachada.
- Hooks React são adaptadores finos: leem estado e chamam métodos das classes,
  sem regra de negócio própria.
- Funções soltas são permitidas apenas para utilitários puros e sem estado.

Restrições do compilador que valem para o código novo:

- sem _parameter properties_ (`constructor(private x: X)`): declare o campo e
  atribua no construtor;
- sem `enum` e `namespace`: use objetos `as const` e uniões de literais;
- imports só de tipo usam `import type`.

## Alternativas consideradas

**Estilo funcional, como na solução anterior.** Menos cerimônia para casos pequenos, mas
sem fronteiras claras o crescimento repetiu o acoplamento que se quer evitar.

**Misturar livremente.** Deixaria cada contribuição escolher um estilo,
dificultando a leitura e a extensão por outra pessoa ou por uma IA.

## Consequências

- Os pontos de extensão ficam visíveis no próprio tipo (porta, estratégia,
  registro);
- testes instanciam classes com dependências falsas, sem mocks de módulo;
- há mais arquivos e alguma cerimônia de construção, aceita em troca da
  clareza.
