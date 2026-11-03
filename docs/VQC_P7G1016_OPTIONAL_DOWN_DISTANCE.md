# P7-G10.16 — Down e Distance opcionais, por snap (coach)

## Funcionalidade

Na **Film Room**, abaixo do vídeo do snap selecionado, aparece um pequeno painel **Down & Distance (opcional)**. O coach pode registrar:

- Down: não informado / 1st / 2nd / 3rd / 4th.
- Distance: número inteiro de 0 a 99 jardas, ou em branco.
- **Salvar situação** para alterar apenas esses metadados; **Limpar ambos** grava dois valores `null`.
- Os campos são independentes: é permitido informar apenas down ou apenas distance.

**Nada fica obrigatório:** snap vazio permanece com `down=null`, `distance=null`, buckets `UNKNOWN`. A API de ingestão, os vídeos, o snap moment, os quatro agentes, QC, benchmark, upload e operações de IA **não dependem** dessa edição. Dados fornecidos manualmente são contexto de tendência, não evidência visual para aprovar classificação, nem ground truth de formação.

## Persistência e segurança

Endpoint `PATCH /api/snaps/:id/situation` sob `requireAuth`, com corpo obrigatório porém com campos *anuláveis*:

```json
{"down":3,"distance":7,"expectedSituationRevision":0}
```

Retorna SnapMaster, permitindo `downBucket='3RD'`, `distanceBucket='LONG (7-10)'` e `situationBucket='3RD LONG (7-10)'`. `null` em qualquer campo produz `UNKNOWN` no bucket correspondente, sem impedir o uso do outro campo em padrões de tendência independentes.

- Validação Zod rejeita valores fora de faixa, frações, strings, sobrescrita de campos de auditoria, buckets arbitrários e outras propriedades inesperadas.
- Transação Firestore valida existência, **ownerId autenticado** e `situationRevision` esperado. Uma aba antiga recebe 409, sem sobrescrever a alteração de outro coach. A revisão é específica para contexto e não modifica `evidenceVersion`.
- O servidor calcula os três buckets, grava `manualSituation={source:'COACH_MANUAL',editedBy,editedAt}` e `updatedAt`. O cliente não pode forjar esses campos.
- O caminho geral de atualização do snap não regrava cópias antigas de `down`/`distance` durante a conclusão assíncrona de análises da IA. Campos derivados deixam de ser editáveis diretamente no DTO legado.
- Não se inicia inferência, FFmpeg, carregamento remoto, reprocessamento, promoção automática de QC nem concessão de dataset com o salvamento.

## Tendências e estatísticas

O motor já dispõe de padrões `Down → Coverage`, `Down → Pressure`, `Distance → Coverage`, `Distance → Pressure` e `Down + Distance → Pressure` usando `downBucket` e `distanceBucket`. Só aparecem em estatísticas quando os demais critérios independentes de qualidade de QC/observação forem satisfeitos. Os metadados manuais **não validam uma cobertura tática não observada**.

**As tendências materializadas não são recalculadas automaticamente no PATCH de contexto:** após revisar os snaps, utilize a ação existente **Recalculate Tendencies** em **Jogos** para atualizar os agregados. A ausência de down/distance nunca gera uma tentativa automática de adivinhação.

## Limites e testes

Este contrato representa apenas **jardas numéricas**; um futuro campo explícito `goalToGo` é necessário caso o staff queira distinguir “3rd & Goal” de “3rd & 3”. Até lá, não inventar essa distinção.

Teste Node/React cobre ausência, edição independente, classificação de buckets, limpeza, validação, não alteração do estado de IA, SSR da interface, estrutura de transação e bloqueio de buckets falsos. O E2E com Auth/API/Firestore Emulators também é acionado para a PR, mas não há testes pagos nem acesso a filmes privados. A correção transacional genérica do restante de `updateSnap` continua rastreada separadamente na issue #12 — não é alegada como resolvida por este endpoint específico.

PR em rascunho; nenhum merge, deploy, acesso GOLD/HOLDOUT, inferência paga ou migração.
