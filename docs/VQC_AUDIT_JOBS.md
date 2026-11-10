# Jobs de auditoria de jogo (`gameAuditJobs`)

Este documento descreve o que cada ação de auditoria grava em `gameAuditJobs` e como isso aparece no status do jogo. Foi escrito a partir do código (`server/services/auditVerificationService.ts`, `server/db/firestoreRepository.ts`, `server/routes/api.ts`), não de memória.

## Os três modos

| Modo | Rota | Roda IA? | Cria snaps? | Grava job? |
| --- | --- | --- | --- | --- |
| `VERIFY_ONLY` | `POST /games/:id/verify-audit` | Não | Não | **Sim, um documento novo a cada chamada**, já com status final |
| `COMPLETE_AUDIT` | `POST /games/:id/complete-audit` | Sim (custo) | Sim, para clipes sem snap | Um job `RUNNING` por jogo, retomado por lote |
| `RETRY_FAILED` | `POST /games/:id/retry-failed` | Sim (custo) | Não | Um job `RUNNING` por jogo, retomado por lote |

## O que o Verify Audit grava

Cada clique em "Verificar auditoria" chama `runGameAuditJobStep(..., { mode: 'VERIFY_ONLY' })`, que:

1. reconcilia o estado dos estágios a partir dos artefatos que já existem, sem chamar IA e sem criar snaps;
2. monta um `GameAuditJob` com `mode: 'VERIFY_ONLY'`, `status: 'COMPLETED'` (ou `'COMPLETED_WITH_ERRORS'` se houver snap falho), `startedAt = completedAt = agora` e o `verificationSummary`;
3. grava esse documento com `createGameAuditJob` e devolve o mesmo job na resposta.

Consequências práticas:

- **Crescem documentos.** Cada verificação adiciona um documento; nenhum é apagado nem expira.
- **Não há trava.** Como o job já nasce concluído, ele não usa o documento `LOCK_<owner>_<jogo>` e não impede nem é impedido por um `COMPLETE_AUDIT` em andamento.
- **O "último job" muda.** `getLatestGameAuditJobForGame` ordena todos os jobs do jogo por `startedAt` e devolve o mais recente, **sem filtrar por modo**. Se o coach verificar depois de uma auditoria interrompida, o status do jogo passa a mostrar o job `VERIFY_ONLY` (concluído) no lugar do job `COMPLETE_AUDIT` que ficou pela metade. O progresso real continua nos snaps; o que muda é qual job o status mostra.
- **`totalTargetSnaps` é 0** nos jobs `VERIFY_ONLY`: eles não têm alvo de processamento, só um resumo.

## Como ler o status

- Para saber se a auditoria terminou, use o `summary` devolvido por `GET /games/:id/audit-status` (calculado na hora a partir dos snaps), não o campo `status` do último job.
- Para saber se há um `COMPLETE_AUDIT` ou `RETRY_FAILED` pendente, procure jobs com `mode` diferente de `VERIFY_ONLY` e `status: 'RUNNING'`.

## Decisão em aberto (não implementada)

Há duas formas de tirar o efeito colateral, ambas mudam comportamento e pedem teste próprio:

1. não gravar job no `VERIFY_ONLY` (a resposta continuaria devolvendo o resumo);
2. fazer `getLatestGameAuditJobForGame` ignorar `VERIFY_ONLY`.

Até alguém decidir, o comportamento acima é o oficial e está fixado em `tests/vqc-audit-jobs-and-health.test.ts`.
