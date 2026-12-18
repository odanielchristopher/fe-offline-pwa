# 0008 — Estilo do DevTools com Tailwind isolado

- **Status:** Aceita
- **Data:** 2026-12-18

## Contexto

O painel do DevTools é parte da biblioteca, não da aplicação. Ele precisa de
identidade própria, a mesma em qualquer projeto que o use, e não pode mudar o
visual da aplicação hospedeira nem depender dele. A primeira versão usava um
CSS Module pequeno, que não comportava os estados, a visão por faixas e os
três layouts responsivos do protótipo aprovado.

## Decisão

O painel usa Tailwind v4 com estas restrições, em
`devtools/react/devtools.css`:

- **Prefixo `oq:`** em todas as utilidades e variáveis do tema
  (`--oq-color-*`), para não colidir com as classes da aplicação.
- **Sem preflight.** Importa só `tailwindcss/theme.css` e
  `tailwindcss/utilities.css`. Um reset mínimo vale apenas dentro de
  `.oq-root`.
- **Tema próprio.** As cores padrão saem (`--color-*: initial`) e entram os
  tokens do painel: fundo, superfícies, linhas, texto, menta e um tom por
  estado.
- **Fontes escaneadas só da pasta** (`source(none)` e `@source './'`).
- **Responsivo por container query**, pela largura do painel e não da janela:
  lado a lado a partir de 760 px, detalhe por cima da lista abaixo disso e
  tela cheia abaixo de 480 px. Alvos de toque crescem com `pointer: coarse`.

O CSS é importado pelo componente, então só entra quando o painel é
carregado. Como o painel é React, fica em `devtools/react`, um adaptador, e
não no núcleo.

## Alternativas consideradas

- **CSS Module ou CSS puro:** isola bem, mas cada estado, tom e layout seria
  escrito à mão, e o painel ficaria mais difícil de manter que o resto do
  projeto.
- **CSS-in-JS:** acrescentaria uma dependência de runtime à biblioteca.
- **Herdar o Tailwind da aplicação:** o painel mudaria de cara conforme o
  tema de cada projeto e quebraria em projetos sem Tailwind.
- **Shadow DOM:** isola por completo, mas complica o diálogo modal, o foco e
  os testes com Testing Library.

## Consequências

- A página carrega duas instâncias de Tailwind em desenvolvimento; o prefixo e
  o tema próprio evitam conflito.
- O build da biblioteca passa a depender do plugin do Tailwind enquanto ela
  estiver dentro deste repositório. O empacotamento separado (Fase 11) precisa
  gerar esse CSS.
- Estilos sem camada da aplicação, como um seletor global de `button`, ainda
  podem vencer o reset do painel. Isso está em
  [LIMITATIONS](../LIMITATIONS.md).
- Classes precisam ser literais para o Tailwind encontrá-las; os tons de cada
  estado ficam em `presentation.ts` como strings completas.
