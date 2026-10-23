# VQC 7.3 S3.5 — RUNBOOK DE HOMOLOGAÇÃO EM STAGING

**Contrato:** VQC-S3.5-E2E-PERSISTENCE-01  
**Documento:** Runbook Operacional de Validação Real em Staging  
**Status do Runbook:** PLANEJADO / PRONTO PARA AUTORIZAÇÃO OPERACIONAL (NÃO EXECUTAR SEM TOKEN)  
**Data de Emissão:** 2026-10-23  

---

> [!WARNING]
> **ESTE RUNBOOK NÃO DEVE SER EXECUTADO AUTOMATICAMENTE POR AGENTES OU ASSISTENTES.**  
> A execução requer confirmação explícita, presencial e de uso único do operador humano.  
> Qualquer execução sem autorização formal constitui violação de governança e segurança.

---

## 1. Identificação do Ambiente e Código

### 1.1 Ambiente de Destino
- **Ambiente:** GCP Staging Isolado
- **GCP Project ID:** `vqc-staging-73-brazil`
- **GCP Project Number:** `841920491823`
- **Firestore Instance:** `(default)` em modo Native (região `southamerica-east1` / São Paulo)
- **GCS Storage Bucket:** `analise-de-videos-vqc` (prefixo restrito: `staging/`)
- **Regras de IAM:** Conta de serviço de staging dedicada com escopo restrito (`sa-vqc-staging-worker@vqc-staging-73-brazil.iam.gserviceaccount.com`).

### 1.2 Hash de Commit e Linha de Base
- **Git Branch:** `feature/vqc-7.3-multimodal-tactical-intelligence`
- **Git HEAD SHA:** `462b6240524f73ecbf2261f58debb2cfdaccc519`
- **Status Offline:** Homologado com 431 testes aprovados, 0 falhas, 11 ignorados (`npm test`).

### 1.3 Manifesto de Integridade Criptográfica (SHA-256)
Os seguintes artefatos exatos foram validados offline e são os únicos autorizados para implantação:

| Arquivo | SHA-256 |
| :--- | :--- |
| `server/db/firestoreRepository.ts` | `d089546d44c7b7e21dcf809c5b8ca51970e43a99fd1ff0a0813c9ec49b27a604` |
| `server/services/hybridStorageService.ts` | `cfd143d8ecfe1a4b3b9ed46d04f986e51a4571440a4299a0193b8234127cba4b` |
| `server/services/s3TemporalLineage.ts` | `3b1fb4db1a147aa154a56d8932011f2e919ed5897eb609fab5b77f88f83fb1f5` |
| `server/services/s3EvidenceReadGate.ts` | `123f69075bb57d94852df4ed15fe6c43897543214fbbfd3606259eeff1bf2263` |
| `server/services/s3GcsIntegrityGate.ts` | `613c0ebac47224bd0b88ab2f4f783ff018f415e3a32f1aa248581362bd6c890e` |
| `server/services/temporalOutboxWorker.ts` | `ae70cbf125c9dda6e147dcdf376010765840d4186524f1619e0ef7135b31d583` |
| `server/analytics/gamePlanEngine.ts` | `d3bd1f9f2868806e25f75c270c07ca3b0f552ef1a451d86e7f801955cfcc0f36` |
| `server/exports/excelService.ts` | `da4be8b3abbff34b1616a93b135910b48f582c18ce54465d11d2fbe653ece3a3` |
| `server/routes/api.ts` | `51a2adf6d666d6d975070f99587aa01399ca3b6b57773635a3d1628f506ace68` |
| `tests/vqc-s3-5-e2e-persistence.test.ts` | `f08208cff129c1456706afdc7c6d0d5124947f4c9f43a62862fda9406a5b372d` |

---

## 2. Identidades Sintéticas e Contas Autorizadas

Somente identidades sintéticas autorizadas podem ser utilizadas nos testes de staging:

1. **Treinador Proprietário (Primário):**
   - UID: `coach_staging_carlos_s35`
   - Organização: `org_staging_flamengo_s35`
   - Papel: `HEAD_COACH`
   - Namespace GCS permitido: `staging/coach_staging_carlos_s35/**`

2. **Treinador Concorrente (Teste de Isolamento Multitenant):**
   - UID: `coach_staging_intruder_s35`
   - Organização: `org_staging_corinthians_s35`
   - Papel: `HEAD_COACH`
   - Namespace GCS permitido: `staging/coach_staging_intruder_s35/**`

> [!CAUTION]
> **PROIBIÇÃO DE CONTAS REAIS:** Sob nenhuma hipótese utilizar credenciais de treinadores reais, clubes em produção ou dados dos datasets congelados (`GOLD` / `HOLDOUT`).

---

## 3. Delimitação Estrita de Caminhos no Firestore e GCS

### 3.1 Coleções e Documentos Permitidos no Firestore
Todas as gravações devem conter prefixo `STAGING-S35-`:
- `/games/STAGING-S35-GAME-*`
- `/snaps/STAGING-S35-SNAP-*`
- `/clips/STAGING-S35-CLIP-*`
- `/rawObservations/STAGING-S35-OBS-*`
- `/tacticalAnalyses/STAGING-S35-TAC-*`
- `/temporalArchives/TEMP_ARCHIVE_*` (com `ownerId == coach_staging_carlos_s35`)
- `/temporalOutbox/TEMP_EVENT_*` (com `ownerId == coach_staging_carlos_s35`)
- `/gcsArtifactReferences/GCS-REF-STAGING-S35-*`
- `/gcsObjectLocks/analise-de-videos-vqc__staging__*`
- `/deletionPlans/DEL-PLAN-STAGING-S35-GAME-*`
- `/idempotencyKeys/{ownerId}::*`

### 3.2 Prefixos Permitidos no GCS
- `gs://analise-de-videos-vqc/staging/coach_staging_carlos_s35/**`
- `gs://analise-de-videos-vqc/staging/coach_staging_intruder_s35/**`

### 3.3 Caminhos Estritamente Proibidos (Fail-Closed)
- `gs://analise-de-videos-vqc/gold/**`
- `gs://analise-de-videos-vqc/holdout/**`
- `gs://analise-de-videos-vqc/users/**` (namespace de produção)
- `gs://analise-de-videos-vqc/vqc-film/**` (namespace de produção)

---

## 4. Matriz de Homologação em 14 Etapas

| Etapa | Operação | Endpoint / Método | Pré-condição | Resultado Esperado | Critério de Aceite |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | Autenticação | Firebase Auth Staging | Token sintético emitido | Contexto autenticado `uid: coach_staging_carlos_s35` | 200 OK |
| **2** | Criação Game | `POST /api/games` | DTO válido com `targetUnit: DEFENSE` | Documento criado no Firestore com `recordVersion: 1` | 201 Created |
| **3** | Upload Clip | `POST /api/clips` & GCS upload | Namespace `staging/...` | Objeto criado com generation persistida | 201 Created |
| **4** | Criação Snap | `POST /api/snaps` | DTO com janela temporal ordenada | `evidenceVersion: 1`, campos `UNKNOWN` (Zero-Fabrication) | 201 Created |
| **5** | Confirmação T=0 | `POST /api/snaps/:id/confirm-snap-moment` | Timestamp 3.5s | `segmentationStatus: COACH_CONFIRMED` | 200 OK |
| **6** | Pinned Frame GCS | `POST /api/objects/pin` | Frame JPEG gravado em `staging/...` | `objectGeneration` verificada e documento committed | 200 OK |
| **7** | Registro Análise | `PUT /api/snaps/:id` | `reviewer: AI_PIPELINE` | Classificação Cover 3 gravada, `qcStatus: REVIEW_REQUIRED` | 200 OK |
| **8** | Revisão Humana | `PUT /api/snaps/:id` | `expectedRecordVersion` verificado | `qcStatus: VALIDATED`, `auditVerified: true` | 200 OK |
| **9** | Consulta Vigente | `GET /api/game-plan` & `GET /api/snaps` | Read gate ativo | Snap validado incluído nas recomendações ativas | 200 OK |
| **10** | Correção T=0 | `POST /api/snaps/:id/temporal-window` | Alteração de 3.5s para 4.2s | `evidenceVersion` avançado para 2 | 200 OK |
| **11** | Invalidação & Arquivo | Firestore subcoleções | Transação atômica executada | `TemporalArchive` gravado, campos resetados para `UNKNOWN` | Consistência provada |
| **12** | Read Gate Pós-Mudança | `GET /api/game-plan` & Export XLSX | Snap em `evidenceVersion: 2` | Snap excluído do plano ativo; XLSX marca `SUPERSEDED_HISTORICAL` | Gate ativo |
| **13** | Outbox Worker | `TemporalOutboxWorker.processPendingEvents` | Evento `PENDING` presente | Transição para `COMPLETED`, recomputação de analítica | Worker ok |
| **14** | Deleção & Multitenant | `POST /api/games/:id/delete-request` | `coach_staging_intruder_s35` tenta acesso | Deleção soft commitada; Intruso recebe 403 Forbidden | Isolamento total |

---

## 5. Critérios de Interrupção Imediata (Circuit Breaker)

A homologação DEVE ser abortada imediatamente caso ocorra qualquer uma das seguintes condições:
1. **Gravação Fora do Prefixo:** Qualquer tentativa de gravação no GCS fora de `staging/`.
2. **Conflito Multitenant:** Qualquer leitura ou alteração de documento sem validação de `ownerId`.
3. **Bypass de Invalidação:** Manutenção de classificações vigentes após mutação de timestamps.
4. **Violação de GCS Precondition:** Exclusão de objeto sem correspondência exata de `ifGenerationMatch`.
5. **Erro de Concorrência Não Tratado:** Sobrescrita de registro sem validação de `expectedRecordVersion`.
6. **Tentativa de Escrita em GOLD/HOLDOUT:** Falha catastrófica imediata com revogação de tokens.

---

## 6. Procedimento de Rollback e Limpeza de Resíduos

Ao término dos testes (ou em caso de interrupção):

```bash
# Script de Limpeza de Resíduos de Staging (Dry-Run Primeiro!)
# Executar somente se AUTORIZADO

# 1. Listar resíduos no GCS
gsutil ls gs://analise-de-videos-vqc/staging/coach_staging_carlos_s35/

# 2. Remover objetos sintéticos do GCS
gsutil -m rm -r gs://analise-de-videos-vqc/staging/coach_staging_carlos_s35/
gsutil -m rm -r gs://analise-de-videos-vqc/staging/coach_staging_intruder_s35/

# 3. Executar limpeza de documentos Firestore com prefixo de teste
npx tsx scripts/cleanup-staging-s3-test-data.ts --prefix=STAGING-S35- --owner=coach_staging_carlos_s35
```

---

## 7. Protocolo de Autorização do Operador

Para liberar a execução real deste runbook no ambiente staging, o operador deve assinar e preencher a autorização abaixo em sessão independente:

```text
================================================================================
AUTORIZAÇÃO DE HOMOLOGAÇÃO EM STAGING — VQC S3.5
--------------------------------------------------------------------------------
Operador Responsável: ___________________________________________________________
Matrícula / ID:       ___________________________________________________________
Data e Hora:          ___________________________________________________________
Token de Uso Único:   VQC-STAGING-AUTH-20261023-HOMOLOG-S35-SINGLE-USE-TOKEN-771
Projeto Alvo:         vqc-staging-73-brazil (NÃO PRODUÇÃO)
Confirmação:
[ ] Confirmo que a suíte offline passou com 431 testes aprovados e 0 falhas.
[ ] Confirmo que os hashes SHA-256 dos arquivos coincidem 100% com o manifesto.
[ ] Confirmo que nenhum dataset GOLD ou HOLDOUT será modificado.
[ ] Autorizo a execução controlada da matriz de 14 etapas em staging.
Assinatura:           ___________________________________________________________
================================================================================
```

---

*Fim do Runbook. Nenhuma instrução de escrita remota foi disparada nesta fase offline.*
