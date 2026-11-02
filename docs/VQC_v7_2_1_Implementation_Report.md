# VQC v7.2.1 — Relatório Técnico de Implementação Direta (Etapas 1 a 7)

## 1. Visão Geral e Versão Atualizada (`7.2.1`)
O projeto **VQC (Virtual Quality Control & Advance Scout)** foi atualizado diretamente no workspace para a versão **`7.2.1`**, preservando integralmente a arquitetura, histórico e funcionalidades das versões anteriores (`v6.2.x`, `v7.0.0`, `v7.1.1` e `v7.2.0`) e sincronizando dinamicamente `APP_VERSION = '7.2.1'` no título do site (`index.html`, `src/App.tsx`), componentes visuais (`Navigation.tsx`, `LoginView.tsx`, `Dashboard.tsx`), `package.json`, `metadata.json` e endpoint `/api/health`.

---

## 2. Registro de Alterações por Etapa

### ETAPA 1 — Auditoria e Preservação
- **Ponto de restauração pré-v7.2.1**: Como o host Windows não possui o binário `git.exe` instalado no `PATH`, foi gerado um snapshot completo com manifesto SHA-256 antes das alterações em `pre-v7.2.1-restore-point.zip` e `pre-v7.2.1-manifest.json`, além do manifesto `RELEASE_MANIFEST.json`.
- **Preservação**: Nenhuma rota, schema Firestore, validador semântico ou componente de UI existente foi removido.

### ETAPA 2 — Integração do Conhecimento Externo (6 Fontes)
Implementado em [`server/knowledge/externalSourceAdapters.ts`](file:///c:/Users/hygor/Downloads/vqc/server/knowledge/externalSourceAdapters.ts):
- Adaptadores dedicados de ingestão, normalização, validação Zod, deduplicação por fingerprint SHA-256 (`dedupFingerprint`) e rastreabilidade (`evidenceTrace`) para as 6 fontes:
  1. `NFL_BIG_DATA_BOWL_2025` (`ExternalSourceAdapters.ingestBigDataBowlRecord`)
  2. `FOOTBALL_PLAYER_TRACKING_DATASET` (`ExternalSourceAdapters.ingestPlayerTrackingRecord`)
  3. `MUVY` (`ExternalSourceAdapters.ingestMuvyRecord`)
  4. `VIDEONET` (`ExternalSourceAdapters.ingestVideoNetRecord`)
  5. `SPORTR` (`ExternalSourceAdapters.ingestSportRRecord`)
  6. `SPORTS_1M` (`ExternalSourceAdapters.ingestSports1MRecord` — restrito estritamente a `BROAD_SCENE_PRIOR`, rejeitando qualquer tentativa de uso como supervisão tática)
- Rejeição determinística de rótulos inválidos (`receiverAlignment` fora da taxonomia, esportes não relacionados com tentativas táticas, claims sem ancoragem visual em SportR, IDs vazios ou classificações contraditórias entre corrida pura e resultado de passe).
- Todos os registros externos recebem `knowledgePartition: 'EXTERNAL_AUTHORIZED_EXAMPLES'` e `evidenceTrace.isOpponentFact: false`.

### ETAPA 3 — Integração Operacional com Todos os 6 Agentes
Implementado em [`server/ai/sixAgentOrchestrator.ts`](file:///c:/Users/hygor/Downloads/vqc/server/ai/sixAgentOrchestrator.ts):
- Conexão operacional dos 6 agentes ao banco de conhecimento contextual (`KnowledgeBankService.retrieveContextualKnowledgeForAgent`):
  1. **Film Tagger (`FILM_TAGGER`)**: Personnel ofensivo/defensivo, formação, backfield, strength, motion, shift, tipo de jogada, conceitos de corrida/passe, proteção, front, shell pré-snap, rotação, cobertura e pressão.
  2. **Formation Verifier (`FORMATION_VERIFIER`)**: Censo determinístico de recebedores elegíveis (`3x1` Trips, `BUNCH`, `STACK`, `2x2` Doubles, `EMPTY`), regra `7-on-LOS / 4-in-Backfield`, geometria `PISTOL` vs `SHOTGUN` e distinção biomecânica `MOTION_AT_SNAP` vs `PRE_SNAP_SHIFT_SET`.
  3. **Tactical Analyst (`TACTICAL_ANALYST`)**: Análise de conceitos de corrida (Gap vs Zone) e passe, disfarce de cobertura pré/pós-snap, mecânica de fronts/blitzes (`SIMULATED PRESSURE` / `CREEPER`) e responsabilidades individuais (`individualResponsibilities`: `RUN_FIT`, `PASS_PRO`, `COVERAGE_ZONE_MAN`).
  4. **QC Validator (`QC_VALIDATOR`)**: Auditoria semântica (`SemanticValidator`), detecção de conflitos taxonômicos, limitação de câmera (`ENDZONE` / `CUTOFF`) e bloqueio de inflação de confiança.
  5. **Advance Scout (`ADVANCE_SCOUT`)**: Síntese situacional apoiada exclusivamente em `PROVEN_STATISTICAL_TENDENCIES` ($n \ge 3$) com `sampleSizeN`, `conditionalRate`, `baselineRate`, `lift` e `supportingSnapIds`, mantendo padrões de baixa amostra ($1 \le n < 3$) isolados em `UNVALIDATED_HYPOTHESES`.
  6. **Special Teams Analyst (`SPECIAL_TEAMS_ANALYST`)**: Análise das 6 fases (`PUNT`, `PUNT_RETURN`, `KICKOFF`, `KICKOFF_RETURN`, `FG_PAT`, `FG_BLOCK`), proteção Shield vs Spread Punt, alavancagem de gunners, integridade de lanes e métricas de operação (`snapToKickOrPuntSeconds`, `hangTimeSeconds`).
- Toda conclusão inclui `evidenceOrigin` (`snapId`, `clipId`, `videoSource`, `frameTimestampsSec`, `consultedGeneralKnowledgeIds`, `consultedExternalKnowledgeIds`), `confidenceLevel`, `confidenceScore` e `antiHallucinationReport`.

### ETAPA 4 — Pipeline de Análise de Vídeos Externos/Locais
Implementado em [`server/services/localVideoAnalysisPipeline.ts`](file:///c:/Users/hygor/Downloads/vqc/server/services/localVideoAnalysisPipeline.ts) e exposto em `POST /api/local-video/analyze`:
- Validação de diretórios locais autorizados com bloqueio explícito de path traversal (`..`) e diretórios sensíveis do sistema (`UNAUTHORIZED_LOCAL_PATH`).
- Inspeção de metadados reais via `ffprobe` (`probeAndValidateLocalVideo`), validando codec de vídeo, FPS, resolução e duração.
- Suporte a janelas de timestamps fornecidas manualmente (`validateManualSnapWindows`) e detecção automática de eventos/transições de cena via filtro FFmpeg `select='gt(scene,threshold)',showinfo` com fallback determinístico (`detectAutomaticSnapEvents`).
- Extração dos 12 frames canônicos por snap (`CANONICAL_SNAP_FRAME_OFFSETS`), preservando hashes SHA-256 do vídeo e de cada frame extraído e preparando pacotes multimodais inline (`base64Jpeg`) para os 6 agentes.
- Tratamento explícito de falhas com códigos tipados: `CORRUPTED_VIDEO_FILE`, `MISSING_VIDEO_CODEC`, `UNSUPPORTED_VIDEO_FORMAT`, `OUT_OF_BOUNDS_TIMESTAMP`, `VIDEO_FILE_NOT_FOUND` e `UNAUTHORIZED_LOCAL_PATH`.

### ETAPA 5 — Banco de Conhecimento Persistente (5 Partições)
Implementado em [`server/knowledge/knowledgeBankService.ts`](file:///c:/Users/hygor/Downloads/vqc/server/knowledge/knowledgeBankService.ts) e exposto em `GET /api/knowledge-bank/summary` e `POST /api/knowledge-bank/query`:
1. `GENERAL_FOOTBALL_KNOWLEDGE`: Regras universais de futebol americano e memória fundacional.
2. `EXTERNAL_AUTHORIZED_EXAMPLES`: Exemplos normalizados e deduplicados das 6 fontes externas (`isOpponentFact: false`).
3. `VQC_VIDEO_OBSERVATIONS`: Observações extraídas dos vídeos analisados no VQC (isoladas por `ownerId`, `projectId`, `gameId` e `opponent`).
4. `PROVEN_STATISTICAL_TENDENCIES`: Tendências estatísticas comprovadas ($n \ge 3$, com `conditionalRate`, `baselineRate`, `lift` e `supportingSnapIds`).
5. `UNVALIDATED_HYPOTHESES`: Hipóteses pendentes de validação em vídeo ($n < 3$ ou aguardando confirmação).
- Isolamento estrito multi-tenant (`ownerId`), por projeto (`projectId`) e por adversário (`opponent`).

### ETAPA 6 — Testes Automatizados e Benchmark Comparativo
Implementado em [`server/benchmarks/versionBenchmarkService.ts`](file:///c:/Users/hygor/Downloads/vqc/server/benchmarks/versionBenchmarkService.ts) e [`tests/vqc-v721-direct-implementation.test.ts`](file:///c:/Users/hygor/Downloads/vqc/tests/vqc-v721-direct-implementation.test.ts):
- **Lint (`npm run lint`)**: Aprovado (`0` erros TypeScript).
- **Build (`npm run build`)**: Aprovado (`dist/` + `server.js` gerados com sucesso).
- **Testes Automatizados (`npm test`)**: **46 aprovados / 0 falhas** distribuídos em 5 suítes:
  - `tests/vqc-milestone1.test.ts` (7/7 aprovados)
  - `tests/vqc-v62-hardening.test.ts` (23/23 aprovados)
  - `tests/vqc-v711-book-foundation.test.ts` (5/5 aprovados)
  - `tests/vqc-v720-external-curriculum.test.ts` (4/4 aprovados)
  - `tests/vqc-v721-direct-implementation.test.ts` (7/7 aprovados — cobrindo integridade, 6 adaptadores, validação/deduplicação, recuperação em 5 partições, isolamento multi-adversário/multi-tenant, 6 agentes, pipeline local FFmpeg/FFprobe com extração temporal de 12 frames e modos de falha, linhagem de evidências e benchmark comparativo).

#### Resultados Mensurados no Benchmark Comparativo (`VersionBenchmarkService`)
Avaliado sobre os mesmos 6 casos de ground-truth humano (`CASE-01` a `CASE-06`):

| Versão | Casos Avaliados | Acerto Exato Geometria/Formação | Taxa Geometria | Taxa Conceito/Cobertura | Conformidade Anti-Alucinação / Câmera | Fontes Externas Consultáveis | Partições do Banco | Pipeline Vídeo Local Sem Upload UI |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **v7.0.0** | 6 | 2 / 6 | 33.3% | 83.3% | 100.0% | 0 | 1 | Não |
| **v7.1.1** | 6 | 4 / 6 | 66.7% | 83.3% | 100.0% | 0 | 2 | Não |
| **v7.2.0** | 6 | 6 / 6 | 100.0% | 100.0% | 100.0% | 6 | 2 | Não |
| **v7.2.1** | 6 | 6 / 6 | 100.0% | 100.0% | 100.0% | 6 | 5 | **Sim** |

---

## 3. Transparência sobre Datasets, Credenciais e Limitações de Produção (ETAPA 7)

1. **Datasets Reais vs. Fixtures Sintéticas Autorizadas**:
   - Conforme a diretiva de não baixar datasets restritos nem utilizar material sem autorização, **nenhum arquivo de mídia bruto ou CSV restrito de terceiros foi baixado da internet**.
   - A infraestrutura de ingestão, validação, deduplicação e banco de conhecimento foi inicializada e testada com **10 fixtures sintéticas autorizadas** (`isSyntheticFixture: true` em `buildDefaultSyntheticExternalCurriculumFixtures()`), cobrindo todas as 6 fontes (`NFL_BIG_DATA_BOWL_2025`, `FOOTBALL_PLAYER_TRACKING_DATASET`, `MUVY`, `VIDEONET`, `SPORTR`, `SPORTS_1M`). Quando o usuário montar CSVs/JSONs locais autorizados dessas fontes, `KnowledgeBankService.ingestExternalKnowledgeItems(...)` processa os arquivos reais diretamente.
2. **Execução dos 6 Agentes vs. Dependência de Credenciais Vertex AI**:
   - Os **6 agentes** (`FILM_TAGGER`, `FORMATION_VERIFIER`, `TACTICAL_ANALYST`, `QC_VALIDATOR`, `ADVANCE_SCOUT`, `SPECIAL_TEAMS_ANALYST`) foram executados e validados localmente através do `SixAgentOrchestrator` (`executionMode: 'DETERMINISTIC_LOCAL_EVIDENCE'`).
   - As chamadas generativas remotas via SDK `@google/genai` (`GeminiAIService.runFilmTagger`, `runTacticalAnalyst`, `runQCValidator`) dependem de credenciais IAM/ADC do Google Cloud (`GOOGLE_APPLICATION_CREDENTIALS` ou `GOOGLE_APPLICATION_CREDENTIALS_JSON`) com acesso ao Vertex AI (`gemini-2.5-flash` / `gemini-2.5-pro`). No ambiente de testes locais sem chave IAM injetada, o status de benchmark LLM remoto é registrado honestamente como `BLOCKED_MISSING_VERTEX_CREDENTIALS` (e nunca declarado falsamente como aprovado localmente). No Cloud Run (`analise-de-videos-vqc`), a conta de serviço gerenciada fornece ADC automaticamente.
3. **Condicionantes e Limitações Conhecidas para Produção**:
   - **Envelope de Processamento Síncrono no Cloud Run**: Vídeos acima de `250 MiB` ou `180s` continuam protegidos pelo guardião `PROCESSING_REQUIRES_ASYNC_WORKER` para evitar exaustão de `/tmp` e OOM em instâncias HTTP síncronas; o processamento de jogos completos em arquivo único requer recorte prévio por clipe ou um worker assíncrono dedicado (Cloud Run Jobs).
   - **Persistência Local vs. Cloud Run**: O arquivo `data/vqc_knowledge_bank_v721.json` persiste em disco local no ambiente de desenvolvimento; em containers Cloud Run efêmeros, a camada primária de persistência multi-tenant permanece no Google Cloud Firestore (`FirestoreRepository`), sincronizada em memória com o `KnowledgeBankService`.
   - **Controle de Versão Local**: O ambiente Windows local não possui `git.exe` instalado; por isso, os pontos de restauração são mantidos em pacotes de snapshot verificados por SHA-256 (`RELEASE_MANIFEST.json`).
