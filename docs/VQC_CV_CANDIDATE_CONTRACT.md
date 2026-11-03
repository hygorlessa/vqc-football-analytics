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

## Próximos passos (fora deste PR)
Ligar o resumo ao Copilot atrás de uma rota somente de leitura com cota e isolamento por dono; fazer o laboratório exportar registros neste formato; revisar a política de armazenamento antes de qualquer persistência.
