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
  `confirmation: 'local'`: a tela não espera o servidor. Cada vistoria tem a
  sua faixa (`inspection:<uid>`), então as escritas dela seguem em ordem e as
  de outras vistorias não esperam.
- **Projeção no módulo.** [`InspectionProjection`](./lib/inspection-projection.ts)
  aplica os comandos pendentes sobre a lista do servidor, e a vistoria criada
  offline aparece com respostas e conclusão. A Fase 8 leva projeções para o
  pacote; esta fica restrita aos tipos do módulo.

## Dados

Locais (`/sites`), itens do checklist (`/checklistItems`) e técnicos
(`/technicians`) vêm do servidor, só para leitura, e ficam persistidos para o
uso offline. Cada vistoria (`/inspections`) guarda as respostas por item:
resultado (conforme, não conforme ou não se aplica) e observação.

## Limites da demonstração

- **ID gerado no aparelho.** O json-server ignora o `id` enviado e cria o
  próprio. A vistoria guarda o ID do aparelho em `uid`, e as escritas
  seguintes procuram a vistoria por ele antes de alterá-la
  ([`InspectionsApi`](./lib/inspections-api.ts)). Uma API real aceitaria o ID
  do cliente e teria um endpoint por resposta.
- **Respostas no mesmo documento.** O `PATCH` do json-server substitui objetos
  aninhados, então cada resposta lê a vistoria e grava o mapa inteiro. A
  ordem da faixa evita que uma resposta apague outra.
- **Uma escrita por resposta.** Responder dez vezes o mesmo item gera dez
  comandos. A compactação entra na Fase 6.
- **Sem fotos.** Anexos entram na Fase 11.
- **Empresas fora do dono.** As mutations pausadas da v1, usadas por
  Empresas, não são separadas por técnico.
