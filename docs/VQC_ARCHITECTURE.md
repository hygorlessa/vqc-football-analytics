# VQC — Arquitetura técnica e fronteiras de evidência

Revisado contra os caminhos do repositório em 2026-10-14. Este documento é um **mapa do código**, não uma certificação de que todos os componentes estão implantados ou calibrados.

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
  |     \-- pacote CANÔNICO de 12 frames por snap
  |-- análises/AI (server/ai/*, server/prompts/*, services de auditoria)
  |     \-- Film Tagger -> Formation Verifier -> Tactical Analyst -> QC
  |-- Evidence/analytics (server/analytics/*, server/types/football.ts)
  |     \-- tendências, vulnerabilidades, tactical dossier, game plan
  \-- exportações (server/exports/*)
~~~

Arquivos relevantes: server/services/auditVerificationService.ts, server/analytics/tendencyEngine.ts, server/analytics/gamePlanEngine.ts, server/ai/claimValidator.ts, server/analytics/multimodalReview.ts, server/types/football.ts.

Toda classificação persistida precisa ser rastreada ao snap, run, evidência, frames e auditoria atual. A UI, a classificação gerada e a decisão final de QC são camadas diferentes. O conhecimento externo em server/curriculum/ pode orientar terminologia; **nunca** vira fato observado do adversário por si só.

## 2. Laboratório isolado para visão computacional (offline, 7.3.2–7.3.3)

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

**Dois packs distintos:** os 12 frames canônicos do servidor **não** são substituídos pelos frames densos PRE-SNAP do laboratório. Não publicar rascunhos offline como observações validadas.

## 3. Contratos e camadas de confiança

- **T=0:** instante confirmado pelo treinador quando necessário; fases pré/post-snap não devem ser misturadas.
- **Linhagem:** snapId + analysisRunId + evidenceVersion + hashes dos bytes, com checagem de frames, cronologia e caminho local.
- **Tempo:** timestampSemantics FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS é somente o instante solicitado ao FFmpeg; não é PTS real certificado.
- **Detecção:** PERSON_CANDIDATE com modelScore não calibrado. O HOG é um classificador de pedestres e pode falhar completamente em perspectiva aérea.
- **Associação:** candidate-track-NN não reconhece o atleta, não corrige homografia e não reidentifica após lacuna de tracking.
- **GOLD humano:** annotations desenhadas MANUAL ou copiadas COPIED_VERIFIED; cópias exigem câmera estática e revisão em cada quadro; não constituem prova de ausência de motion.
- **Benchmark:** pareamento IoU >= 0,5 com métricas de detecção; switch de ID só em pares consecutivos com o mesmo atleta confirmado por treinador; reportar pares não comparáveis. Nenhuma métrica certifica formação, motion, coverage ou conceito ofensivo.
- **Tática/QC:** hipótese -> evidências independentes -> análise semântica -> revisão humana -> elegibilidade por dimensão. Contradições resultam em UNKNOWN/CONTESTED/INSUFFICIENT; não serão promovidas automaticamente.

## 4. Política de segurança e custos

Mídia de atletas e arquivos GOLD devem ficar em armazenamento privado local, fora do Git. Não misturar vídeos de treino/desenvolvimento com HOLDOUT. Não chamar Vertex, fazer deploy, upload ou acessar custos GCP como parte de testes offline sem consentimento explícito. Executar somente modelos localmente licenciados/compatíveis.

## 5. Mapa para manutenção

| Mudança | Ponto de partida | Verificações |
| --- | --- | --- |
| Film Room, confirmação de snap | src/pages/FilmRoom.tsx; server/analytics/snapMomentConfirmation.ts | tests/vqc-v73-snap-moment-confirmation.test.ts e testes relacionados |
| Frames canônicos / vídeo | server/services/videoProcessingService.ts | testes de ingestão/FFmpeg e contratos de 12 fases |
| Motion & QC | server/analytics/temporalMotionEvidence.ts; server/services/auditVerificationService.ts | tests/vqc-v731-temporal-motion-evidence.test.ts |
| Detecção offline | scripts/detect-players-offline.py; server/analytics/playerDetections.ts | tests/test_offline_person_detector.py, vqc-v732-* |
| Anotação/cópias | scripts/annotate-players-offline.py | tests/test_offline_coach_annotator.py; tests/vqc-v733-annotation-copy-ui.test.ts |
| Benchmark visual | server/analytics/visualBenchmark.ts; scripts/benchmark-visual-offline.ts | tests/vqc-v733-visual-benchmark*.test.ts |
| Regras, tendências e gameplan | server/analytics/*; server/types/football.ts | testes específicos + verificação de claims e denominadores |

Veja docs/VQC_COLLABORATION.md para divisão de trabalho entre ChatGPT, Codex e Antigravity.
