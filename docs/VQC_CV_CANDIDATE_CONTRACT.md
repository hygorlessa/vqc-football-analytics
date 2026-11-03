# VQC CV candidate contract (read-only input for the Coach Copilot)

Status: IMPLEMENTADO e TESTADO COM MATERIAL SINTÉTICO. Não é VALIDADO POR TREINADOR nem HOMOLOGADO EM VÍDEO REAL.
Código: `server/analytics/cvCandidateContract.ts`. Testes: `tests/vqc-cv-candidate-contract.test.ts`. Nada neste contrato é ligado ao `CopilotEngine.ask()` ainda.

## Por quê
O laboratório offline `nflpipe` (fora deste repositório, em `C:\Users\hygor\VQC-tools`) produz hipóteses: linha de scrimmage, calibração de campo, início do snap e grupos de trilhas candidatas.
Elas só chegam ao Copilot como **candidatos com origem**, nunca como fato tático. O validador é puro, falha fechado e não grava nada.

## Invariantes
1. Proveniência obrigatória: `snapId`, `evidenceVersion`, `analysisRunId`, ferramenta/versão e `sourceVideoSha256` (SHA-256 minúsculo).
2. `modelConfidence` é pontuação do modelo (0–1 ou `null`), nunca confiança tática.
3. `confirmedIdentity` é sempre `false`: caixa não é atleta, trilha unida não é jogador reconhecido. Nomes, ids de elenco e números de camisa são proibidos no payload.
4. `persist` é sempre `false`: nenhum candidato vai para SnapMaster, Film Tagger, RawObservations, Tendency ou Game Plan.
5. `canUseInTacticalAnalysis` só pode ser `true` com `reviewStatus = HUMAN_CONFIRMED`, `reviewerId` e `reviewedAtUtc`.
6. Formação, motion/shift, cobertura e tipo de jogada não fazem parte de um candidato CV (`formation`, `motion`, `shift`, `coverage`, `playType`, `runConcept`, `passConcept`, `front`, `blitz` são proibidos em qualquer nível do payload).
7. Geometria em campo (`LOS_LINE`, `SNAP_ONSET`, `MERGED_TRACK_GROUP`) só é `CANDIDATE` com `calibration.status = valid`; caso contrário `UNKNOWN`/`INSUFFICIENT`/`ABSTAINED`.
8. `MERGED_TRACK_GROUP` declara `abstentionPolicy` e `gateParameters`.
9. Instante de pedido de seek do FFmpeg não é PTS verificado (`timestampSemantics`). `REAL_VIDEO_HOMOLOGATED` não pode ser declarado sem confirmação humana.

## `digestCvCandidates(records, eligibleSnapIds)`
Mantém só candidatos válidos de snaps elegíveis e gera uma linha cautelosa por candidato ("NÃO confirmado", nível de validação, ferramenta). Sem candidatos válidos, o resumo é vazio e o Copilot deve dizer que não há evidência CV.

## Evidência que sustenta cada tipo (laboratório, DEVELOPMENT D03–D05, um revisor; tudo PROVISÓRIO)
- Calibração de campo e propagação para câmera em movimento: erro de 0,15–0,33 jd em pontos reservados (D03–D05). Exige marcos manuais por clipe.
- LOS: direção ~2,5° com homografia validada; posição mediana ~0,5 h, não confiável em todo clipe (não adotada como confiável).
- Grupos de trilhas: 31 de 32 junções confirmadas por humano (limite inferior 0,84), com filtro de cor e abstenção; restritas a jogadores em campo, intervalos de até 20 quadros.
- Não adotados: separação de times por cor, snap automático como T0 sem revisão humana.

## Ligação ao Copilot (`server/analytics/copilotRequest.ts`)
`POST /api/copilot/ask` aceita `cvCandidates` opcional (no máximo 25 objetos, 32.000 caracteres). A resposta ganha `cvEvidence` somente quando a requisição enviou candidatos; sem eles, a resposta é idêntica à do motor.
- Os candidatos são **hipóteses enviadas pelo cliente**: forma e coerência são validadas pelo contrato, mas a proveniência declarada (hash, ferramenta) **não é autenticada** pelo servidor. `cvEvidence.origin = REQUEST_SUPPLIED` e a nota na resposta dizem isso.
- Só passam candidatos de snaps elegíveis do adversário consultado do próprio usuário; o resto é rejeitado com o motivo (`SNAP_NOT_ELIGIBLE` ou o código do contrato).
- Nunca alteram estatísticas, tendências, texto da resposta nem snaps citados, e nada é persistido.
- A tela do Copilot mostra o bloco em âmbar, rotulado "não confirmados".

## Entrada na tela (gaveta do Copilot)
O botão "Anexar candidatos CV" lê o arquivo exportado pelo laboratório **no navegador** (`src/components/copilot/cvCandidateFile.ts`): aceita uma lista JSON ou `{ "candidates": [...] }`, valida cada registro com o mesmo contrato,
descarta os inválidos (mostrando quantos) e limita a 25 registros / 32.000 caracteres. Os registros ficam só no estado do componente, nesta sessão; nada é gravado e a origem declarada não é verificada (decisão do operador: proveniência **não autenticada**).
O laboratório (`nflpipe/export_candidates.py`) gera esses registros e um fixture sintético garante paridade entre os dois validadores (`tests/vqc-cv-candidate-lab-parity.test.ts`).

## Próximos passos (fora deste PR)
Se candidatos passarem a circular entre pessoas: assinatura pelo laboratório com verificação no servidor. Se precisarem de fluxo de revisão humana na tela: persistência por equipe, o que muda a regra `persist = false` e exige regras de acesso e testes próprios.
