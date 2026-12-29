# 0010 — Formato e ciclo de vida do registro

- **Status:** Aceita
- **Data:** 2026-12-23
- **Alterada por:** [ADR-0011](./0011-descarte-de-tipo-aposentado-respeita-a-faixa.md),
  no descarte de tipos aposentados,
  [ADR-0012](./0012-comando-vencido-so-pode-ser-descartado.md), no reenvio de
  comandos vencidos, e [ADR-0015](./0015-assunto-edicao-e-compactacao.md), na
  referência da idade.

## Contexto

O comando gravado tem tipo, payload, estado, tentativas, faixa e datas. Três
situações comuns em aplicações de campo não cabem nesse formato:

- **o código muda e o aparelho não:** um aparelho fica dias offline, recebe
  uma versão nova do app e restaura comandos gravados no formato antigo;
- **comandos esquecidos:** um comando parado por semanas pode não fazer mais
  sentido quando a conexão voltar;
- **aparelho compartilhado:** uma pessoa sai, outra entra, e a fila da
  primeira não pode ser mostrada nem enviada com as credenciais da segunda.

A [ADR-0004](./0004-comandos-sem-handler.md) já previa respostas para tipos
renomeados e comandos parados (migração e idade máxima), sem defini-las. Esta
ADR as define antes de o pacote ter usuários, porque cada mudança posterior no
formato gravado exigiria migrar dados que estão nos aparelhos.

Duas restrições valem para tudo o que segue:

- a [receita mínima](../PRINCIPLES.md#10-simples-por-padrão) não muda: toda
  capacidade aqui é opcional e desligada por padrão;
- tipos podem ser declarados depois da restauração, quando um módulo carregado
  sob demanda é aberto (ADR-0004).

## Decisão

### Versão do payload e migração

Cada tipo declara a versão atual do seu payload e as migrações das versões
anteriores, na própria declaração:

```ts
tanStackOfflineAdapter.mutationOptions({
  mutationKey: ['users', 'create'],
  mutationFn: (payload: UserV2) => httpClient.post('/users', payload),
  offline: {
    version: 2,
    migrate: { 1: (old: UserV1): UserV2 => splitName(old) },
  },
});
```

- O comando gravado passa a ter `version`. Um tipo sem `version` está na
  versão 1. Registros sem o campo são lidos como versão 1.
- `migrate[n]` converte um payload da versão `n` para a `n + 1`. O motor aplica
  as migrações em cadeia até a versão atual. Migrações são funções puras e
  síncronas, de JSON para JSON.
- **Momento:** a migração acontece quando o tipo é declarado. O motor converte
  os comandos daquele tipo e **regrava** cada um na versão atual, mantendo ID,
  sequência e faixa. Um comando de um tipo ainda não declarado continua no
  formato em que foi gravado e aguarda, como em ADR-0004. Quem carrega módulos
  sob demanda aceita essa limitação; quem precisa enviar sem abrir a tela usa o
  registro antecipado.
- **Migração que falha** (a função lança erro, ou falta um passo da cadeia):
  o comando vira falha terminal, visível, sem tentar enviar. A aplicação decide
  entre descartar e corrigir numa versão seguinte.
- **Comando de versão mais nova que o código** (por exemplo, após o rollback
  de um deploy): o comando aguarda, no mesmo estado _aguardando handler_ que já
  existe, com o motivo `newer-version`. Quando uma versão compatível do tipo for
  declarada, ele volta a ser elegível.

O estado _aguardando handler_ ganha o campo `reason`:
`'missing-type' | 'newer-version'`. Não há estado novo na máquina de estados.

### Tipos renomeados e removidos

- **Renomeado:** o tipo novo declara os nomes antigos em `replaces`. Ao
  declarar, o motor regrava os comandos dos tipos antigos com o tipo novo e
  então aplica as migrações.

  ```ts
  offline: { type: 'users.delete', replaces: ['users.remove'] }
  ```

- **Removido:** a configuração do motor lista os tipos aposentados e a ação.
  Na restauração, os comandos desses tipos são descartados (`discard`) ou
  viram falha terminal (`fail`), com o evento `retired`.

  ```ts
  new OfflineEngine({ storage, retiredTypes: { 'users.archive': 'discard' } });
  ```

  Um tipo aposentado não precisa de módulo nem de handler, então a sua
  declaração fica na configuração do motor. Isso não repete nenhuma outra
  declaração: o tipo não existe mais em lugar nenhum do código.

As duas declarações podem sair do código quando nenhum aparelho tiver mais
comandos antigos. Com validade configurada, esse prazo é conhecido.

### Validade

- Sem validade por padrão.
- A validade é global, com sobreposição por tipo:
  `expiry: { maxAgeMs, action }`, em que `action` é `discard` ou `fail`.
- **Referência:** a idade conta a partir de `createdAt`, o relógio do aparelho
  no momento da gravação. Um relógio errado antecipa ou atrasa o vencimento;
  o pacote não tenta corrigir e a documentação registra o risco.
- **Momento:** a validade é avaliada na restauração, antes de cada passagem de
  envio e no prazo do próximo vencimento, pelo mesmo agendador que já cuida do
  backoff. Um comando em envio não expira durante o envio.
- **Faixas:** um comando vencido que tem comandos depois dele na mesma faixa
  vira falha terminal, **qualquer que seja a ação configurada**. A faixa para e
  espera uma decisão (reenviar ou descartar), porque descartar em cascata
  apagaria comandos que não venceram, e seguir enviaria, por exemplo, a edição
  de um registro cuja criação foi descartada. A ação `discard` só remove o
  comando vencido quando ele é o último da sua faixa. No FIFO global, toda a
  fila é uma faixa.
- `FailureKind` ganha `expired`. O evento `expired` é emitido nos dois casos.
- Quem aguarda a resposta de um comando que expira recebe `CommandExpiredError`
  no descarte, ou o erro da falha terminal, como já acontece em `discard()`.

### Dono da fila

Sem `owner` na configuração, nada muda: uma fila única, como hoje.

Com `owner`, a aplicação escolhe explicitamente o que acontece na troca de
dono:

```ts
new OfflineEngine({
  storage,
  owner: { onChange: 'keep' }, // ou 'clear', ou (change) => 'keep' | 'clear'
});

engine.setOwner(user.id); // no login
engine.setOwner(null); // no logout
```

- Não existe padrão para `onChange`. A escolha depende do risco aceito pela
  aplicação, e a documentação explica as duas opções:
  - `keep`: os comandos do dono anterior ficam no aparelho, separados, e só
    saem quando ele voltar. O motor nunca os mostra nem os envia com outro
    dono. Quem tem acesso às ferramentas do navegador ainda consegue lê-los;
  - `clear`: tudo o que o pacote guarda do dono anterior é apagado antes de o
    novo dono começar. Pendências não enviadas são perdidas.
- A função recebe `{ previous, next, pendingCount }` e devolve a ação.
- **Troca** é um `setOwner(id)` com um ID diferente do último dono gravado.
  Sair e entrar com o mesmo usuário não é troca. O último dono fica gravado
  num registro de controle do motor, para a troca ser percebida depois de um
  reload.
- Com `owner` configurado e sem dono definido, o motor fica inativo:
  `enqueue` rejeita e nada é enviado.
- **Separação física:** cada dono tem a sua coleção, `commands:` seguido do
  ID codificado. As consultas, os hooks e o DevTools só veem o dono atual.
- **Limpeza:** `engine.clearOwner(id)` apaga os comandos daquele dono e chama
  cada parte do pacote que guarda dados por dono, por meio de uma porta
  `OwnerScopedStore` com `clear(owner)`. O cache de leitura e, nas fases
  seguintes, pacotes e anexos implementam essa porta. O que a aplicação guarda
  por conta própria é responsabilidade dela.
- Criptografia dos dados no aparelho está fora do escopo: no navegador, a chave
  ficaria no mesmo JavaScript que lê os dados.

### Relatório da passagem

- Uma passagem é uma execução do envio, do início até não restar trabalho
  pronto.
- `sync()` resolve com o relatório, e o evento `syncCompleted` o entrega em
  toda passagem, inclusive no modo automático, em que ninguém chama `sync()`.
- O relatório traz início, fim e os IDs por resultado: enviados, com retry
  agendado, falhas por tipo e expirados.
- Mostrar ou não o relatório, e como, é decisão da aplicação. O pacote só o
  disponibiliza.

### Gerador de IDs

O padrão passa a ser, em ordem: `crypto.randomUUID()`; um UUID v4 próprio a
partir de `crypto.getRandomValues()`; e, se nenhum existir, o motor recusa a
construção pedindo `generateId`. O fallback por data e contador sai, porque não
é único entre aparelhos e quebraria a idempotência no servidor.

## Alternativas consideradas

**Versão global do esquema da aplicação.** Um número para o app inteiro e uma
lista central de migrações. Cria um segundo lugar para manter em sincronia com
as declarações e obriga a revisar todos os tipos quando um só muda.

**Migrar na hora do envio, sem regravar.** Funciona sem saber quando o tipo
foi declarado, mas a conversão roda a cada tentativa, e o DevTools e as
consultas mostram um formato que o código atual não usa.

**Descartar ou falhar comandos de versão mais nova.** Descartar perde dado num
rollback que pode ser revertido em minutos. Falhar convida o usuário a reenviar
algo que o código não entende.

**Validade com descarte em cascata na faixa.** Simples de explicar, mas apaga
comandos que ainda não venceram.

**Um motor por usuário, criado pela aplicação.** Evita `setOwner`, mas troca a
instância que os hooks, os adaptadores e o DevTools usam, e deixa a percepção
da troca de usuário com cada aplicação.

**Dono gravado em cada comando, numa coleção só.** Uma consulta esquecida
mostraria comandos de outro dono; a coleção por dono torna o isolamento a
regra, não um filtro.

**Um padrão para `onChange`.** `keep` deixaria dados de uma pessoa visíveis
fisicamente para a próxima sem que a aplicação tenha escolhido isso; `clear`
apagaria trabalho sem que ela tenha escolhido isso. Nenhum dos dois é seguro
como escolha silenciosa.

## Consequências

- O registro gravado ganha `version`. Os demais campos não mudam; dono e
  validade não são gravados no comando.
- A receita mínima não muda: versão, validade, dono e tipos aposentados são
  opcionais.
- A declaração de um tipo passa a aceitar `version`, `migrate`, `replaces` e
  `expiry`, no adaptador TanStack e em `engine.define`.
- Novos eventos: `migrated`, `retired`, `expired` e `syncCompleted`. `sync()`
  passa a resolver com o relatório.
- **Migração mantém o ID.** Um comando migrado depois de uma tentativa chega ao
  servidor com a mesma chave de idempotência e um corpo em outro formato. Para
  o servidor, é a mesma operação. A [receita](../IDEMPOTENCY.md) deixa de
  tratar "mesma chave, corpo diferente" como erro nesse caso.
- O DevTools mostra o dono atual, o motivo de cada espera e os comandos
  vencidos.
- Vistorias, o módulo de campo da demonstração, simula o login com um seletor
  de técnico, sem autenticação real, para exercitar a troca de dono.
