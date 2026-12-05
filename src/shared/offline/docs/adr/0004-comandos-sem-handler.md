# 0004 — Comandos sem handler: espera, modo estrito e registro antecipado

- **Status:** Aceita
- **Data:** 2026-12-05

## Contexto

A [ADR-0001](./0001-fila-propria-de-comandos.md) define que declarar uma
operação offline já registra o seu handler. A declaração fica no módulo da
funcionalidade, então o registro só acontece quando esse módulo é carregado.

Em aplicações com carregamento sob demanda (rotas lazy, _code splitting_), a
fila restaurada no boot pode conter comandos de um tipo cujo módulo ainda não
foi carregado nesta sessão:

1. o usuário exclui um registro offline e o comando entra na fila;
2. fecha e reabre a aplicação por outra tela;
3. o motor restaura a fila, mas ninguém declarou aquele tipo ainda.

A v1 evita o problema com uma lista central importada no boot, ao custo de
declarar cada operação duas vezes e de carregar todos os módulos no início.

## Decisão

### Estratégia `missingHandler`

O comportamento diante de um comando sem handler é uma estratégia da
configuração:

```ts
new OfflineEngine({
  storage,
  missingHandler: 'wait', // padrão
});
```

- **`wait` (padrão):** o comando continua na fila no estado _aguardando
  handler_. Quando o tipo for declarado, o motor é avisado e o comando volta a
  ser elegível para envio. Nada é descartado.
- **`strict`:** um comando sem handler na restauração gera erro explícito.
  Indicado para desenvolvimento e testes, para revelar tipos renomeados ou
  esquecidos.

O estado _aguardando handler_ é público: aparece na inspeção da fila, emite
evento e é contado no estado exposto para a interface.

### Registro antecipado opcional

Para quem usa carregamento sob demanda e precisa que a fila seja enviada sem
abrir a tela correspondente, o consumidor pode registrar tipos antecipadamente,
aceitando conscientemente a declaração em dois lugares (o mesmo trade-off da
v1). Duas formas, ambas explícitas:

- **definição importada no boot:** a declaração é importada em um ponto central,
  como na v1;
- **carregador sob demanda:** o tipo é associado a uma função que importa o
  módulo quando o motor precisar enviar o comando, preservando o _code
  splitting_.

A forma exata da API é definida na Fase 2 do [roadmap](../ROADMAP.md).

### Riscos registrados

**Módulo que nunca carrega na sessão.** Com `wait` e sem registro antecipado, o
comando só é enviado quando o módulo for carregado. O risco é tornado visível
(estado público, evento, aviso em desenvolvimento) e a saída é o registro
antecipado.

**Comando órfão.** Se uma nova versão da aplicação renomeia ou remove um tipo, o
handler nunca chega, e o motor não consegue distinguir "ainda não carregou" de
"não existe mais". Respostas previstas:

- aviso em desenvolvimento para tipo desconhecido;
- política de idade máxima configurável para comandos parados;
- migração de tipos e payloads entre versões (pergunta em aberto do roadmap);
- visualização na ferramenta de desenvolvimento (Fase 4).

**Ordem.** Enviar um comando de um registro enquanto um anterior do mesmo
registro está aguardando pode quebrar a lógica (por exemplo, a edição chegar
antes da criação). Regra: a ordem é garantida dentro de uma **faixa** (por
padrão, o registro alterado); um comando parado bloqueia somente a sua faixa e
os comandos que dependem dele, nunca a fila inteira. Detalhada nas Fases 3 e 5.

## Alternativas consideradas

**Falhar ou descartar o comando.** Perde dados do usuário em silêncio.

**Exigir registro de todos os tipos no boot.** Volta à declaração duplicada e
anula o carregamento sob demanda para todos, mesmo quem não precisa.

## Consequências

- O padrão preserva os dados e a declaração única.
- Quem precisa de envio sem abrir a tela tem uma saída explícita e documentada,
  escolhendo o trade-off.
- O motor passa a precisar de faixas de ordenação e de um estado
  _aguardando handler_ na máquina de estados do comando.
- A ferramenta de desenvolvimento ganha um caso de uso concreto: mostrar
  comandos parados e o motivo.
