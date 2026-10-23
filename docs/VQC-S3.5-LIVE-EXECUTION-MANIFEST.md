# VQC 7.3 S3.5 — MANIFESTO DEFINITIVO DE EXECUÇÃO LIVE

**Contrato:** VQC-S3.5-LIVE-EXECUTION-READINESS-01  
**Manifest SHA-256:** `a91e61c0594c709f4d00b30c25489003e2cc064affafeb6a8d69266c729f0081`  
**Run ID Exclusivo:** `a35f79b18d244f0e927c653018e47ab9`  
**Data de Emissão:** 2026-10-23  

---

## 1. Identificação do Ambiente e Governança de Escopo

- **Target Project ID:** `analise-de-videos-vqc-staging`
- **Target Project Number:** `86434161634`
- **Target Bucket:** `vqc-film-analise-de-videos-vqc-staging` (Região: `southamerica-east1` / São Paulo)
- **Database Firestore:** `(default)` em modo Native
- **Commit SHA Auditado:** `6b4e202ffc27747d6aec8837d690f7c930c3ad73`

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
   - Namespace GCS: `vqc-film/users/coach_staging_carlos_s35/clips/vqc_s35_clip_a35f79b18d244f0e927c653018e47ab9/**`
2. **Coach Intruso (Isolamento Multitenant):**
   - UID: `coach_staging_intruder_s35`
   - Papel: `HEAD_COACH`
   - Namespace GCS: `vqc-film/users/coach_staging_intruder_s35/clips/vqc_s35_clip_a35f79b18d244f0e927c653018e47ab9/**`

### 2.2 Identificadores Sintéticos com Ancoragem Criptográfica (`runId`)
- **Game ID:** `vqc_s35_game_a35f79b18d244f0e927c653018e47ab9`
- **Clip ID:** `vqc_s35_clip_a35f79b18d244f0e927c653018e47ab9`
- **Snap ID:** `vqc_s35_snap_a35f79b18d244f0e927c653018e47ab9`
- **Raw Observation ID:** `vqc_s35_rawobs_a35f79b18d244f0e927c653018e47ab9`
- **Tactical Analysis ID:** `vqc_s35_tac_a35f79b18d244f0e927c653018e47ab9`
- **GCS Artifact Ref ID:** `vqc_s35_gcsref_a35f79b18d244f0e927c653018e47ab9`
- **Outbox Event ID:** `vqc_s35_outbox_a35f79b18d244f0e927c653018e47ab9`
- **Deletion Plan ID:** `vqc_s35_del_a35f79b18d244f0e927c653018e47ab9`

### 2.3 Caminhos GCS Delimitados e Tamanhos Máximos
- `vqc-film/users/coach_staging_carlos_s35/clips/vqc_s35_clip_a35f79b18d244f0e927c653018e47ab9/frame_a35f79b18d244f0e927c653018e47ab9.jpg` (Máx: 1 MB)
- `vqc-film/users/coach_staging_intruder_s35/clips/vqc_s35_clip_a35f79b18d244f0e927c653018e47ab9/frame_a35f79b18d244f0e927c653018e47ab9.jpg` (Máx: 1 MB)
- Upload de clip sintético limitado a no máximo 10 MB.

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
- **Firestore:** Exclusão cirúrgica por chave exata de documento (`vqc_s35_game_${runId}`, `vqc_s35_clip_${runId}`, `vqc_s35_snap_${runId}`, `vqc_s35_outbox_${runId}`).
- **GCS:** Exclusão via `ifGenerationMatch` estritamente para os dois caminhos de frame em `scopedGcsPaths`.
- **Proibições Absolutas:** Proibida exclusão de coleções inteiras, scans por prefixo ou exclusão de bucket.
