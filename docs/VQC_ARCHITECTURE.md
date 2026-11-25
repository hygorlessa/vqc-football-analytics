# VQC — Arquitetura técnica e fronteiras de evidência

Revisado contra os caminhos do repositório em 2026-11-25 (mapa base de 2026-10-20 atualizado para plano nominal de 24 frames). Este documento é um **mapa do código**, não uma certificação de que todos os componentes estão implantados ou calibrados.

## 1. Aplicação integrada (online, quando configurada)

~~~text
React/Vite (src/App.tsx, src/pages/*, src/api/client.ts)
            |
          /api
            |
Node/Express (server.ts, server/routes/api.ts)
  |-- Firebase auth (server/middleware/authMiddleware.ts)
  |-- Firestore (server/db/firestoreRepository.ts)
  |-- GCS/media (server/services/cloudStorageService.ts)
  |-- FFmpeg (server/services/videoProcessingService.ts)
  |     \-- pacote CANÔNICO de até 24 frames por snap (offsets deduplicados em clipes curtos)
  |-- análises/AI (server/ai/*, server/prompts/*, services de auditoria)
  |     \-- Film Tagger -> Formation Verifier -> Tactical Analyst -> QC
  |-- Evidence/analytics (server/analytics/*, server/types/football.ts)
  |     \-- tendências, vulnerabilidades, tactical dossier, game plan
  \-- exportações (server/exports/*)
~~~

Arquivos relevantes: server/services/auditVerificationService.ts, server/analytics/tendencyEngine.ts, server/analytics/gamePlanEngine.ts, server/ai/claimValidator.ts, server/analytics/multimodalReview.ts, server/types/football.ts.

Toda classificação persistida precisa ser rastreada ao snap, run, evidência, frames e auditoria atual. A UI, a classificação gerada e a decisão final de QC são camadas diferentes. O conhecimento externo em server/curriculum/ pode orientar terminologia; **nunca** vira fato observado do adversário por si só.

## 2. Laboratório isolado para visão computacional (offline, 7.3.2–7.3.4)

~~~text
Vídeo de DEVELOPMENT autorizado + T=0 humano
  |-- scripts/extract-dense-pre-snap.ts
  |     \-- até 45 JPEGs PRE-SNAP + dense-manifest.json
  |          |-- SHA-256 do vídeo, frames, run e tempos de SEEK
  |          |-- scripts/annotate-players-offline.py
  |          |      \-- GOLD humano cego (local; revisão de cada frame)
  |          |-- scripts/detect-players-offline.py
  |          |      \-- HOG baseline / YOLOX ONNX compatível (opcional)
  |          |          \-- detecções normalizadas, não identificadas
  |          \-- scripts/review-dense-detections.ts
  |                \-- checagem de integridade e linhagem
  |                     |-- scripts/associate-players-offline.ts
  |                     |      \-- tracklets candidatos (sem motion aprovado)
  |                     \-- scripts/benchmark-visual-offline.ts
  |                            \-- GOLD + detecções: métricas e CSV locais
  |
  \-- NÃO grava automaticamente em Film Tagger, RawObservations,
      SnapMaster, QC, Firestore, GCS, tendências nem Game Plan
~~~

Implementações: server/analytics/densePreSnapFrames.ts; playerDetections.ts; playerAssociation.ts; visualBenchmark.ts; independentPlayerTracking.ts. O rastreador de textura independente é um experimento de pixels, não um detector de identidade por atleta.

**Dois packs distintos:** os até 24 frames canônicos do servidor **não** são substituídos pelos frames densos PRE-SNAP do laboratório. Não publicar rascunhos offline como observações validadas.

O caminho experimental 7.3.4 acrescenta outra fronteira isolada:

~~~text
Registry/ledger DEVELOPMENT + manifesto e frames locais
  |-- âncora humana do frame 0: 22 caixas + 22 TORSO_CENTER
  |-- runner cego: pixels + inicialização, sem GOLD posterior
  |     |-- MIL / Optical Flow ROI / template / baselines
  |     \-- supervisor MIL+Flow com política V1 ou V2 explícita
  |-- anotação humana posterior, em processo separado
  \-- avaliador pós-run: métricas estratificadas + cobertura/abstenção

Saídas privadas fora do Git -> nenhuma promoção automática para agentes táticos
~~~

Contratos Zod ficam em `server/analytics/*Schema.ts`; os produtores Python
validam as mesmas versões, hashes e fronteiras. O supervisor recebe uma política
congelada explícita: V1 permanece somente para replay histórico e V2 não pode ser
declarada melhor sem comparação quantitativa independente.

## 3. Contratos e camadas de confiança

- **T=0:** instante confirmado pelo treinador quando necessário; fases pré/post-snap não devem ser misturadas.
- **Linhagem:** snapId + analysisRunId + evidenceVersion + hashes dos bytes, com checagem de frames, cronologia e caminho local.
- **Tempo:** timestampSemantics FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS é somente o instante solicitado ao FFmpeg; não é PTS real certificado.
- **Detecção:** PERSON_CANDIDATE com modelScore não calibrado. O HOG é um classificador de pedestres e pode falhar completamente em perspectiva aérea.
- **Associação:** candidate-track-NN não reconhece o atleta, não corrige homografia e não reidentifica após lacuna de tracking.
- **GOLD humano:** annotations desenhadas MANUAL ou copiadas COPIED_VERIFIED; cópias exigem câmera estática e revisão em cada quadro; não constituem prova de ausência de motion.
- **Benchmark:** pareamento IoU >= 0,5 com métricas de detecção; switch de ID só em pares consecutivos com o mesmo atleta confirmado por treinador; reportar pares não comparáveis. Nenhuma métrica certifica formação, motion, coverage ou conceito ofensivo.
- **Trajectory GOLD:** `TORSO_CENTER` humano e centro geométrico de caixa são semânticas distintas; frame 0 é âncora e não entra na acurácia.
- **Supervisor:** V1/V2 recebem MIL e Flow congelados; cobertura e abstenção são publicadas separadamente de erros, e identidade permanece não certificada.
- **Multiclipes:** autorização, split e grupo de correlação são verificados antes de cada leitura. A proteção reduz acessos acidentais, mas não derrota um operador privilegiado do sistema operacional.
- **Tática/QC:** hipótese -> evidências independentes -> análise semântica -> revisão humana -> elegibilidade por dimensão. Contradições resultam em UNKNOWN/CONTESTED/INSUFFICIENT; não serão promovidas automaticamente.
- **Formação:** `formationRules.ts` separa personnel de alinhamento e exige um censo AT_SNAP coerente antes da promoção. Para o contrato padrão, esquerda + direita + backfield contabiliza os cinco eligíveis não-QB uma vez; TE attached e RB flexed seguem o alinhamento, não o roster role. Trips inclui `3X1/1X3` e a superfície two-back `3X0/0X3`. Verifier e QC comparam distribuição e lado, não apenas o nome amplo da família. Estruturas especiais ainda não modeladas falham fechadas.

## 4. Política de segurança e custos

Mídia de atletas, GOLD, ledgers e relatórios operacionais devem ficar em armazenamento privado local, fora do Git. Escritas privadas que apontem para a raiz do repositório falham fechadas. Não misturar vídeos de treino/desenvolvimento com HOLDOUT. Não chamar Vertex, fazer deploy, upload ou acessar custos GCP como parte de testes offline sem consentimento explícito. Executar somente modelos localmente licenciados/compatíveis.

## 5. Mapa para manutenção

| Mudança | Ponto de partida | Verificações |
| --- | --- | --- |
| Film Room, confirmação de snap | src/pages/FilmRoom.tsx; server/analytics/snapMomentConfirmation.ts | tests/vqc-v73-snap-moment-confirmation.test.ts e testes relacionados |
| Frames canônicos / vídeo | server/services/videoProcessingService.ts | testes de ingestão/FFmpeg e contratos de 12 fases |
| Motion & QC | server/analytics/temporalMotionEvidence.ts; server/services/auditVerificationService.ts | tests/vqc-v731-temporal-motion-evidence.test.ts |
| Detecção offline | scripts/detect-players-offline.py; server/analytics/playerDetections.ts | tests/test_offline_person_detector.py, vqc-v732-* |
| Anotação/cópias | scripts/annotate-players-offline.py | tests/test_offline_coach_annotator.py; tests/vqc-v733-annotation-copy-ui.test.ts |
| Benchmark visual | server/analytics/visualBenchmark.ts; scripts/benchmark-visual-offline.ts | tests/vqc-v733-visual-benchmark*.test.ts |
| Trajectory GOLD | scripts/annotate-trajectories-offline.py; server/analytics/trajectoryGoldSchema.ts | tests/test_offline_trajectory_annotator.py; tests/vqc-v734-trajectory-gold.test.ts |
| Tracking/supervisor | scripts/run-trajectory-trackers-offline.py; scripts/supervise-multiathlete-tracking-offline.py | testes Python e Zod vqc-v734 correspondentes |
| Dataset multiclipes | scripts/multiclip_tracking_dataset.py; server/analytics/multiClipTrackingDatasetSchema.ts | tests/test_offline_multiclip_tracking_dataset.py; tests/vqc-v734-multiclip-dataset.test.ts |
| Regras, tendências e gameplan | server/analytics/*; server/types/football.ts | testes específicos + verificação de claims e denominadores |
| Formação/personnel | server/football/formationRules.ts; server/ai/semanticValidator.ts; server/prompts/footballKnowledgeBase.ts | tests/vqc-v735-formation-census.test.ts + benchmarks de formação |

Veja docs/VQC_COLLABORATION.md para divisão de trabalho entre ChatGPT, Codex e Antigravity.
