# 0014 — Componentes do painel com controller e apresentação

- **Status:** Aceita
- **Data:** 2026-12-28
- **Complementa:** a [ADR-0002](./0002-componentes-em-classes.md), que trata
  hooks React como adaptadores finos. O núcleo continua em classes.

## Contexto

O painel React do DevTools (`devtools/react`) é a única parte do pacote com
interface. Os componentes maiores misturam três coisas no mesmo arquivo:

- regras puras, como ordenar faixas por gravidade, filtrar pela busca ou
  montar os campos do detalhe;
- estado de interação, como a busca digitada, a confirmação do descarte ou a
  aba aberta;
- JSX com as classes do Tailwind.

Misturados, o cálculo só é testado pela interface, e peças compartilhadas
acabam morando no arquivo de quem as criou primeiro: o `Empty`, usado por
quatro visões, ficava em `lane-list.tsx`.

## Decisão

Os componentes do painel separam regra, estado e apresentação.

- **Regras puras em `.ts`.** Tudo que transforma dados sem estado do React é
  função pura num arquivo próprio, testada com Vitest sem renderizar nada.
  Textos e formatos continuam em `presentation/`.
- **Controller para o estado.** Um componente com estado ou efeitos tem um hook
  `use<Componente>Controller`, no arquivo `use-<componente>-controller.ts`.
  O controller guarda o estado, chama as regras puras e devolve o que a tela
  precisa. Ele não contém JSX nem classes do Tailwind.
- **O componente chama o próprio controller.** `LaneList` chama
  `useLaneListController(props)` e só renderiza. O pai passa apenas as props de
  entrada.
- **Sem controller vazio.** Componentes sem estado (`Chip`, `Empty`, a barra de
  abas) recebem props e renderizam. Não ganham um hook só para seguir o padrão.
- **Pastas por área do painel**, com imports diretos: `lanes/`, `detail/`,
  `shell/` e `common/` para peças usadas por mais de uma área. Sem `index.ts`
  interno; a entrada pública continua sendo `devtools/react/index.ts`
  ([ADR-0007](./0007-inspecao-do-motor.md)).

A convenção vale para `devtools/react`. A aplicação de demonstração
(`src/modules`) não é regida pelas ADRs do pacote.

## Alternativas consideradas

**Componentes compostos (`Lane.List`, `Lane.Card`).** O padrão compensa quando
quem usa monta as partes e elas compartilham estado por contexto. No painel,
cada área tem um único consumidor interno, que já monta as próprias partes; e
exportar um objeto de componentes atrapalha o Fast Refresh.

**Contêiner que chama o controller e injeta o resultado num componente puro.**
Separa ainda mais, mas dobra o número de componentes sem ganho de teste: as
regras já são testadas como funções puras.

**Manter tudo no componente.** Menos arquivos, mas as regras só são testadas
pela interface e os arquivos crescem com responsabilidades diferentes.

## Consequências

- As regras do painel ganham testes unitários diretos.
- Cada pasta mostra o que pertence a uma área do painel, e peças comuns ficam
  em `common/`.
- Há mais arquivos por componente com estado: apresentação, controller e, às
  vezes, regras.
- Componentes novos do painel seguem a convenção; os existentes são migrados
  área por área.
