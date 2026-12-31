# Integração offline de Vistorias

Vistorias é o **módulo de campo** da demonstração: um técnico vai a um local,
responde um checklist e conclui a vistoria, muitas vezes sem conexão. O
módulo cresce junto com o pacote; cada fase do
[roadmap](../../shared/offline/docs/ROADMAP.md) acrescenta o caso que
exercita.

## O que a Fase 5 entrega

- **Login simulado e fila por técnico.** O app pede um técnico antes de
  mostrar qualquer tela ([`TechnicianSession`](../../shared/lib/technician-session.ts)).
  O técnico é o dono da fila do `OfflineEngine` (`setOwner`), então Usuários
  e Vistorias usam a fila de quem está conectado. Não há senha.
- **Troca de técnico.** Se o técnico anterior deixou escritas sem enviar, um
  modal pergunta se elas ficam guardadas até ele voltar ou se são apagadas
  ([`OwnerChangePrompt`](../../shared/lib/owner-change-prompt.ts), ligado ao
  `owner.onChange`). Sem pendências, a troca não pergunta nada.
- **Cache de leitura na troca.** O pacote só separa o cache de leitura por
  dono na Fase 8. Até lá, a aplicação reinicia todas as queries na troca,
  menos a lista de técnicos. Offline, o técnico seguinte só vê o que baixar
  depois.
- **Perfil de campo.** As três escritas (`inspections.create`,
  `inspections.answer` e `inspections.complete`) usam
  `confirmation: 'local'`: a tela não espera o servidor. As escritas de uma
  vistoria seguem em ordem na sua faixa, e as de outras vistorias não esperam.
- **Projeção no módulo.** [`InspectionProjection`](./lib/inspection-projection.ts)
  aplica os comandos pendentes sobre a lista do servidor, e a vistoria criada
  offline aparece com respostas e conclusão. A Fase 8 leva projeções para o
  pacote; esta fica restrita aos tipos do módulo.

## O que a Fase 6 entrega

- **Assunto.** As três escritas declaram a vistoria como assunto
  (`inspectionSubject`), e a faixa vem dele. A tela da vistoria acha os comandos
  dela por `filterBySubject`, sem conhecer o payload de cada tipo.
- **Uma resposta por item na fila.** `inspections.answer` declara `compact` por
  `itemId`: responder de novo, ou completar a observação, atualiza o comando que
  ainda não saiu. Os itens não dependem uns dos outros, então a resposta nova
  pode passar à frente das respostas de outros itens.
- **Trocar o local.** Uma vistoria que nunca saiu do aparelho aceita a correção
  do local, com `engine.edit` sobre o comando de criação. Depois de uma
  tentativa, o servidor pode já ter a vistoria, e o módulo esconde o botão. A
  regra é do módulo ([`findUnsentCreation`](./lib/unsent-creation.ts)); o pacote
  aceitaria a edição, com um ID novo.

## O que a Fase 7 entrega

- **Cadastrar local sem conexão.** A escolha do local tem "Cadastrar local", com
  nome e endereço. O local recebe um ID temporário do aparelho e já pode ser
  escolhido; a lista o marca como "Ainda não enviado"
  ([`projectSites`](./lib/site-projection.ts)).
- **A vistoria espera o local.** `sites.create` declara `serverId`, e
  `inspections.create` declara `dependsOn` com o local:

  | Momento                      | Fila                                          | Vistoria enviada com |
  | ---------------------------- | --------------------------------------------- | -------------------- |
  | Sem conexão                  | criar local `tmp-1`, criar vistoria (`tmp-1`) | —                    |
  | O servidor cria o local `42` | criar vistoria (`tmp-1`)                      | —                    |
  | A vistoria sai               | vazia                                         | `siteId: '42'`       |

  O handler converte o ID com `resolveId`. A tela usa `engine.resolveId`
  ([`useSites`](./hooks/use-sites.ts)), então o nome do local aparece antes e
  depois do envio.

- **Local recusado.** A falha do cadastro aparece na lista de vistorias, e a
  vistoria continua esperando. Se o técnico descarta o cadastro, a vistoria vira
  falha e aceita "Trocar local", que a devolve à fila. As respostas não se perdem.

## Dados

Locais (`/sites`), itens do checklist (`/checklistItems`) e técnicos
(`/technicians`) vêm do servidor e ficam persistidos para o uso offline. Só os
locais podem ser criados no aparelho. Cada vistoria (`/inspections`) guarda as
respostas por item: resultado (conforme, não conforme ou não se aplica) e
observação.

## Limites da demonstração

- **ID gerado no aparelho.** O json-server ignora o `id` enviado e cria o
  próprio. A vistoria guarda o ID do aparelho em `uid`, e as escritas
  seguintes procuram a vistoria por ele antes de alterá-la
  ([`InspectionsApi`](./lib/inspections-api.ts)). Uma API real aceitaria o ID
  do cliente e teria um endpoint por resposta.
- **Respostas no mesmo documento.** O `PATCH` do json-server substitui objetos
  aninhados, então cada resposta lê a vistoria e grava o mapa inteiro. A
  ordem da faixa evita que uma resposta apague outra.
- **Local só antes do envio.** A API não tem uma escrita para trocar o local de
  uma vistoria que já chegou ao servidor.
- **Sem fotos.** Anexos entram na Fase 11.
- **Empresas fora do dono.** As mutations pausadas da v1, usadas por
  Empresas, não são separadas por técnico.
