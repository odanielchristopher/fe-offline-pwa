# 0003 — Núcleo sem dependências; integrações como adaptadores

- **Status:** Aceita
- **Data:** 2026-12-05

## Contexto

A v1 usa o TanStack Query como base por ser uma solução consolidada e conhecida
no mercado. Isso acelerou o primeiro uso, mas amarrou o pacote a uma biblioteca
de leitura, ao React e ao IndexedDB. Um motor offline reutilizável em projetos
diferentes não pode supor qual biblioteca de estado, framework de interface ou
armazenamento a aplicação usa.

## Decisão

O pacote é dividido em **núcleo** e **adaptadores**.

- O **núcleo** contém a fila de comandos, a sincronização, as estratégias, os
  eventos e os contratos (portas). Não tem dependências de terceiros.
- APIs da plataforma (IndexedDB, Web Storage, `fetch`, Web Locks,
  BroadcastChannel, `navigator`) só são usadas dentro de adaptadores, nunca
  diretamente pelas classes do núcleo.
- **Adaptadores de plataforma sem dependências** (memória, Web Storage,
  IndexedDB, conectividade do navegador) podem ser distribuídos junto com o
  núcleo.
- **Adaptadores de integração** (TanStack Query, React) dependem do núcleo e
  declaram a biblioteca integrada como _peer dependency_. O núcleo nunca importa
  um adaptador de integração.
- O armazenamento é uma porta com um contrato pequeno e assíncrono (gravar, ler,
  remover e listar registros por coleção). A fila é construída sobre esse
  contrato.
- Cada adaptador de armazenamento declara as garantias que oferece, como
  durabilidade e transações. O núcleo consulta essas garantias em vez de supor
  que todos os armazenamentos são iguais.

A regra vale desde a Fase 1 do [roadmap](../ROADMAP.md): todo código novo nasce
no núcleo ou em um adaptador, nunca acoplado a uma biblioteca no núcleo.

## Alternativas consideradas

**Manter o TanStack Query como base do núcleo.** Menos código de integração,
mas o pacote ficaria inútil para aplicações sem TanStack, e cada limite da
biblioteca seria um limite do motor (ver
[ADR-0001](./0001-fila-propria-de-comandos.md)).

**Núcleo genérico com API universal para todas as bibliotecas.** Esconderia as
diferenças entre ferramentas e obrigaria o desenvolvedor a aprender uma segunda
forma de escrever leituras e escritas, contrariando o princípio do modelo
mental nativo.

## Consequências

- Cada integração exige um adaptador, com testes próprios.
- O contrato de armazenamento é o menor denominador comum; recursos que nem
  todo armazenamento oferece precisam de degradação explícita e documentada.
- A v1 continua acoplada ao TanStack até ser substituída pelas fases do roadmap.
- O núcleo pode ser testado sem navegador, com adaptadores em memória.
