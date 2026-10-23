# VQC 7.3 S3.5 — MANIFESTO DEFINITIVO DE EXECUÇÃO LIVE

**Contrato:** VQC-S3.5-GOVERNANCE-HARDENING-01  
**Manifest SHA-256:** `e8e68fd6bba899433781cba1f97a43da21194962aef0c92ec64840a0aa2e5e1c`  
**Run ID Exclusivo:** `a35f79b18d244f0e927c653018e47ab9`  
**Data de Emissão:** 2026-10-23  

---

## 1. Identificação do Ambiente e Governança de Escopo

- **Target Project ID:** `analise-de-videos-vqc-staging`
- **Target Project Number:** `86434161634`
- **Target Bucket:** `vqc-film-analise-de-videos-vqc-staging` (Região: `southamerica-east1` / São Paulo)
- **Database Firestore:** `(default)` em modo Native
- **Parent Commit Auditado:** `6b4e202ffc27747d6aec8837d690f7c930c3ad73`

### 1.1 Fingerprints SHA-256 Independentes do Código Executável
Para eliminar a dependência circular entre commit SHA e o manifesto, o manifesto ancora os hashes criptográficos independentes de cada arquivo executável aprovado (governança de staging, persistência transacional, integridade de mídia, motor de linhagem e outbox assíncrono):

| Arquivo Executável | SHA-256 Fingerprint |
| :--- | :--- |
| `server/staging/stagingAuthorizationService.ts` | `923cbe9e889fc8e12f2c8ae7701eff2881bfb095c9fd0f1465cfc92bbaac5bdf` |
| `server/staging/stagingPreflightService.ts` | `d730b04580995caa72050439085f09e9a9991a7356c2da9e90eecaaa028e943a` |
| `server/staging/gcsProvisioningSafety.ts` | `d56470ef4fd9f19217dd61973f29a3a35a70a7205298cbc9e24cee84b23553ed` |
| `tools/staging-s35/cors-staging.json` | `eb2f4026446eeb19d83193a796e246f63d3e575d0f89f9f2b68bbd6f51d442de` |
| `tools/staging-s35/00-readonly-preflight.ps1` | `372077f24c9db66f5df5848f901bde116b48490e99caabdbe1bb49779e0060ca` |
| `tools/staging-s35/01-operator-provisioning.ps1` | `c5dce36a5fed5ac339f8ae400122d2ba9576704174fd0dcabb1289890497969b` |
| `tools/staging-s35/s35-live-executor.ts` | `f2556e860e7ce4d213094f714367088371ff5b4ab39a4bea999ee6bfd8caeeb1` |
| `server/db/firestoreRepository.ts` | `d089546d44c7b7e21dcf809c5b8ca51970e43a99fd1ff0a0813c9ec49b27a604` |
| `server/services/hybridStorageService.ts` | `b67444cc138383b1c37610e054b41e0ae60b44ffaad00b991e2a8ef5b871499e` |
| `server/services/s3EvidenceReadGate.ts` | `123f69075bb57d94852df4ed15fe6c43897543214fbbfd3606259eeff1bf2263` |
| `server/services/temporalOutboxWorker.ts` | `ae70cbf125c9dda6e147dcdf376010765840d4186524f1619e0ef7135b31d583` |
| `server/services/s3TemporalLineage.ts` | `3b1fb4db1a147aa154a56d8932011f2e919ed5897eb609fab5b77f88f83fb1f5` |
| `server/services/s3GcsIntegrityGate.ts` | `15817c59b95e98c715fc2e873161c5aa6415e446298469ae6e47ca1e2265c09b` |
| `server/routes/api.ts` | `51a2adf6d666d6d975070f99587aa01399ca3b6b57773635a3d1628f506ace68` |

> [!CAUTION]
> **REGRAS INVIOLÁVEIS DE ESCOPO:**
> - Estritamente proibido qualquer acesso ao projeto `analise-de-videos-vqc` (`706973594445`) ou bucket de produção.
> - Estritamente proibido o uso ou modificação dos datasets congelados `GOLD` ou `HOLDOUT`.
> - Toda gravação e deleção deve ser restrita aos identificadores ancorados em `runId`.

---

## 2. Identidades Sintéticas e Recursos Delimitados

### 2.1 Identidades Sintéticas Autorizadas
1. **Coach Primário (Carlos):**
   - UID: `coach_staging_carlos_s35`
   - Papel: `HEAD_COACH`
   - Namespace GCS: `staging/coach_staging_carlos_s35/runs/a35f79b18d244f0e927c653018e47ab9/**`
2. **Coach Intruso (Isolamento Multitenant):**
   - UID: `coach_staging_intruder_s35`
   - Papel: `HEAD_COACH`
   - Namespace GCS: `staging/coach_staging_intruder_s35/runs/a35f79b18d244f0e927c653018e47ab9/**`

### 2.2 Identificadores Sintéticos com Ancoragem Criptográfica (`runId`)
- **Game ID:** `vqc_s35_game_a35f79b18d244f0e927c653018e47ab9`
- **Clip ID:** `vqc_s35_clip_a35f79b18d244f0e927c653018e47ab9`
- **Snap ID:** `vqc_s35_snap_a35f79b18d244f0e927c653018e47ab9`
- **Raw Observation ID:** `vqc_s35_rawobs_a35f79b18d244f0e927c653018e47ab9`
- **Tactical Analysis ID:** `vqc_s35_tac_a35f79b18d244f0e927c653018e47ab9`
- **GCS Artifact Ref ID:** `vqc_s35_gcsref_a35f79b18d244f0e927c653018e47ab9`
- **Outbox Event ID:** `vqc_s35_outbox_a35f79b18d244f0e927c653018e47ab9`
- **Object Lock Key:** `vqc-film-analise-de-videos-vqc-staging__staging__coach_staging_carlos_s35__runs__a35f79b18d244f0e927c653018e47ab9__games__vqc_s35_game_a35f79b18d244f0e927c653018e47ab9__snaps__vqc_s35_snap_a35f79b18d244f0e927c653018e47ab9__frames__frame_00105.jpg`
- **Deletion Plan ID:** `DEL-PLAN-vqc_s35_game_a35f79b18d244f0e927c653018e47ab9`

#### 2.2.1 Documentos Auxiliares Determinísticos Mapeados (`scopedAuxiliaryDocIds`)
- **Temporal Archive ID:** `TEMP_HISTORY_c11dd3c58e65c6f6ce8a6617af7f50b99d0809eae43aece86bfaafea4167e2e3`
- **Temporal Outbox Event ID:** `TEMP_EVENT_c11dd3c58e65c6f6ce8a6617af7f50b99d0809eae43aece86bfaafea4167e2e3`
- **Temporal Idempotency ID:** `TEMP_IDEMP_6576fd2b4bfff769fc74adc3db82cb0e224762e352c180911f9d7cf68dfb02c3`
- **Game Creation Idempotency ID:** `e1b7025039f6b181e355dcc36ed187d05a6b1c03180a853b346067c2018e8b20`
- **Snap Creation Idempotency ID:** `788b863d4f0d2aa6cd18672bc70a288de3fc73418092101a7efbfe0bdff1b296`
- **Deletion Request Idempotency ID:** `938ad5b515bff024958ae9be3879dbe6aa084c2c5c95ca5ce123914cf998faa3`

### 2.3 Caminhos GCS Delimitados e Tamanhos Máximos
- `staging/coach_staging_carlos_s35/runs/a35f79b18d244f0e927c653018e47ab9/games/vqc_s35_game_a35f79b18d244f0e927c653018e47ab9/clips/vqc_s35_clip_a35f79b18d244f0e927c653018e47ab9.mp4` (Máx: 10 MB)
- `staging/coach_staging_carlos_s35/runs/a35f79b18d244f0e927c653018e47ab9/games/vqc_s35_game_a35f79b18d244f0e927c653018e47ab9/snaps/vqc_s35_snap_a35f79b18d244f0e927c653018e47ab9/frames/frame_00105.jpg` (Máx: 1 MB)

### 2.4 Coleções Firestore Autorizadas (Caminhos Reais do Repositório)
Toda mutação no Firestore é restrita estritamente aos nomes canônicos utilizados pela base de código:
- `games`
- `clips`
- `snaps`
- `temporalArchives`
- `temporalOutbox`
- `temporalIdempotency`
- `gcsObjectLocks`
- `idempotencyKeys`
- `staging_auth_ledger`
- `deletionPlans`

---

## 3. Matriz dos 14 Cenários e Estados Esperados

| Etapa | Operação | Alvo | Pré-condição | Estado Esperado | Critério de Aceite |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | Autenticação | Firebase Auth Staging | Token sintético emitido | Contexto autenticado `uid: coach_staging_carlos_s35` | 200 OK |
| **2** | Criação Game | `POST /api/games` | DTO válido com `targetUnit: DEFENSE` | Documento criado no Firestore com `recordVersion: 1` e ID do manifesto | 201 Created |
| **3** | Upload Clip | `POST /api/clips` | Namespace staging autorizado | Objeto GCS gravado com generation persistida | 201 Created |
| **4** | Criação Snap | `POST /api/snaps` | Janela temporal ordenada | `evidenceVersion: 1`, campos táticos estritamente `UNKNOWN` | 201 Created |
| **5** | Confirmação T=0 | `POST /api/snaps/:id/confirm-snap-moment` | Timestamp 3.5s | `segmentationStatus: COACH_CONFIRMED` | 200 OK |
| **6** | Pinned Frame GCS | `POST /api/objects/pin` | Frame JPEG em namespace do manifesto | `objectGeneration` verificada e documento committed | 200 OK |
| **7** | Registro Análise | `PUT /api/snaps/:id` | `reviewer: AI_PIPELINE` | Classificação Cover 3 gravada, `qcStatus: REVIEW_REQUIRED` | 200 OK |
| **8** | Revisão Humana | `PUT /api/snaps/:id` | `expectedRecordVersion` verificado | `qcStatus: VALIDATED`, `auditVerified: true` | 200 OK |
| **9** | Consulta Vigente | `GET /api/game-plan` & `GET /api/snaps` | Read gate ativo | Snap validado incluído nas recomendações ativas | 200 OK |
| **10** | Correção T=0 | `POST /api/snaps/:id/temporal-window` | Alteração de 3.5s para 4.2s | `evidenceVersion` avançado para 2 | 200 OK |
| **11** | Invalidação & Arquivo | Firestore subcoleções | Transação atômica executada | `TemporalArchive` gravado, campos resetados para `UNKNOWN` | Consistência provada |
| **12** | Read Gate Pós-Mudança | `GET /api/game-plan` & Export XLSX | Snap em `evidenceVersion: 2` | Snap excluído do plano ativo; XLSX marca `SUPERSEDED_HISTORICAL` | Gate ativo |
| **13** | Outbox Worker | `TemporalOutboxWorker.processPendingEvents` | Evento `PENDING` presente | Transição para `COMPLETED`, recomputação de analítica | Worker ok |
| **14** | Deleção & Multitenant | `POST /api/games/:id/delete-request` | `coach_staging_intruder_s35` tenta acesso | Deleção soft commitada; Intruso recebe 403 Forbidden | Isolamento total |

---

## 4. Mecanismos de Proteção, Concorrência e Anti-Replay

1. **Anti-Replay Local (Cross-Process):**
   - Utiliza bloqueio exclusivo em arquivo `.lock` com `O_EXCL` (`wx`), re-leitura sincronizada e troca atômica via `renameSync`.
   - Provado em teste automatizado: múltiplos processos compartilhando o mesmo ledger rejeitam consumo do mesmo token.
2. **Anti-Replay Distribuído (Firestore Transactional):**
   - Transação atômica na coleção `staging_auth_ledger` sob a chave `tokenDigest`.
   - Garante consumo único mesmo entre instâncias distintas no Cloud Run.
3. **Assinatura V4 Keyless:**
   - Realizada pela identidade `vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com`.
   - `roles/iam.serviceAccountTokenCreator` concedido em si própria permite assinatura de URLs V4 sem expor chaves JSON privadas.
4. **Proteção Financeira:**
   - Volume total planejado: < 2 MB de uploads, < 15 leituras/8 escritas Firestore.
   - Custo estimado para a bateria completa: < R$ 0,05 (menos de 5 centavos).

---

## 5. Critérios de Interrupção Imediata (Stop Criteria)

A homologação DEVE ser abortada com status fail-closed imediato se:
1. Qualquer chamada ou payload contiver menção a `analise-de-videos-vqc` ou número `706973594445`.
2. Ocorrer erro 403 ou falha de IAM inesperada no bucket `vqc-film-analise-de-videos-vqc-staging`.
3. Ocorrer violação de ordenação temporal (`snapMomentSeconds` fora do intervalo `[clipStartSeconds, clipEndSeconds]`).
4. Ocorrer conflito de concorrência não tratado (`expectedRecordVersion` divergente).
5. O acesso multitenant não falhar com 403 Forbidden para o usuário intruso.
6. Qualquer tentativa de escrita ou leitura for detectada fora dos `scopedIds` manifestados.

---

## 6. Plano de Limpeza e Rollback Confinado

O processo de cleanup opera **exclusivamente sobre os IDs deste manifesto**:
- **Firestore:** Exclusão cirúrgica por chave exata de documento delimitada em `scopedIds` e `scopedAuxiliaryDocIds`. Preservação imutável de registros anti-replay na coleção `staging_auth_ledger` (proibido reaproveitamento de tokens).
- **GCS:** Exclusão via `ifGenerationMatch` estritamente para os objetos em `scopedGcsPaths` (clip sintético MP4 e frame JPEG).
- **Proibições Absolutas:** Proibida exclusão de coleções inteiras, scans por prefixo, exclusão do ledger anti-replay ou exclusão de bucket.

---

## 7. Comandos do Executor Controlado

### 7.1 Dry-Run Integral (Execução Local Offline/Simulada)
Executa a validação completa de invariantes, contratos e scoped IDs sem tocar a nuvem:
```bash
npx tsx tools/staging-s35/s35-live-executor.ts
```

### 7.2 Execução Live em Staging (Requer Autorização Explícita do Operador)
Exige token de uso único vinculado a este manifesto e frase explícita de confirmação:
```bash
$env:VQC_S35_OPERATOR_AUTH_TOKEN = "<TOKEN_S35_DO_OPERADOR>"
npx tsx tools/staging-s35/s35-live-executor.ts --execute-live --confirm "I_CONFIRM_S35_LIVE_HOMOLOGATION"
```

