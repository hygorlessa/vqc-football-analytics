# VQC 7.3 S3.5 — RUNBOOK DE HOMOLOGAÇÃO EM STAGING (CORRIGIDO)

**Contrato:** VQC-S3.5-STAGING-SCOPE-FIX-01  
**Documento:** Runbook Operacional de Validação em Staging & Escopo Seguro  
**Status do Runbook:** ESCOPO PREFLIGHT PRONTO / EXECUÇÃO LIVE BLOQUEADA POR GCS PENDENTE  
**Data de Emissão:** 2026-10-23  

---

> [!CAUTION]
> **ESTE RUNBOOK NÃO DEVE SER EXECUTADO AUTOMATICAMENTE POR AGENTES OU ASSISTENTES.**  
> A execução requer confirmação explícita, presencial e de uso único do operador humano.  
> Qualquer execução sem autorização formal constitui violação grave de governança e segurança.
> 
> **STATUS ATUAL DE EXECUÇÃO LIVE:** `VQC_S3_5_STAGING_SCOPE_BLOCKED`  
> O projeto staging canônico (`analise-de-videos-vqc-staging`) está no plano Spark e **não possui bucket GCS provisionado** (consulta read-only retornou 0 buckets). Nenhuma gravação live pode ocorrer até o provisionamento manual de bucket autorizado. É expressamente proibido auto-criar buckets ou utilizar o bucket de produção `analise-de-videos-vqc`.

---

## 1. Identificação do Ambiente e Governança de Escopo

### 1.1 Ambiente de Destino Homologado (Referência Canônica S2)
- **Ambiente:** GCP Staging Isolado
- **GCP Project ID:** `analise-de-videos-vqc-staging`
- **GCP Project Number:** `86434161634`
- **Firebase Web App ID:** `1:86434161634:web:229c86037422f9e5f50fbb`
- **Firebase Auth Domain:** `analise-de-videos-vqc-staging.firebaseapp.com`
- **Firestore Instance:** `(default)` em modo Native (região `southamerica-east1` / São Paulo)
- **Service Account de Impersonação (Keyless ADC):** `vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com`
- **Perfil Local ADC Isolado:** `%LOCALAPPDATA%\VQC\s2-gcloud\application_default_credentials.json`

### 1.2 Destinos Estritamente Proibidos (Fail-Closed)
- **PRODUÇÃO GCP Project ID:** `analise-de-videos-vqc` (rejeição mandatória)
- **PRODUÇÃO GCP Project Number:** `706973594445` (rejeição mandatória)
- **PRODUÇÃO GCS Bucket:** `analise-de-videos-vqc` (rejeição mandatória mesmo sob subprefixos como `staging/`)
- **PROJETO NÃO HOMOLOGADO:** `vqc-staging-73-brazil` / `841920491823` (rejeição mandatória)

---

## 2. Diagnóstico Read-Only e Escopo GCS

### 2.1 Auditoria do Bucket de Staging
1. Consulta estritamente read-only executada no projeto de staging:
   ```bash
   gcloud storage buckets list --project=analise-de-videos-vqc-staging
   # Resultado comprovado: [] (0 buckets existentes)
   ```
2. **Conclusão:** O bucket `analise-de-videos-vqc` utilizado no runbook anterior pertence à PRODUÇÃO. Ele foi removido e barrado pelo validador fail-closed.
3. **Bucket Alvo Esperado (quando provisionado):** `vqc-film-analise-de-videos-vqc-staging`
4. **Regra de Invariante:** Se o bucket esperado não existir ou não estiver acessível, a execução live é bloqueada imediatamente. É proibido criar buckets automaticamente ou alterar permissões IAM via scripts.

---

## 3. Identidades Sintéticas e Contas Autorizadas

Somente identidades sintéticas autorizadas com UIDs distintos podem ser utilizadas nos testes de staging:

1. **Treinador Proprietário (Primário - Coach A):**
   - UID: `coach_staging_carlos_s35` (ou UID homologado na S2 via `VQC_S2_USER_A_UID`)
   - Papel: `HEAD_COACH`
   - Namespace GCS permitido no bucket staging: `vqc-film/users/coach_staging_carlos_s35/**`

2. **Treinador Concorrente (Teste de Isolamento Multitenant - Coach B):**
   - UID: `coach_staging_intruder_s35` (ou UID homologado na S2 via `VQC_S2_USER_B_UID`)
   - Papel: `HEAD_COACH`
   - Namespace GCS permitido no bucket staging: `vqc-film/users/coach_staging_intruder_s35/**`

> [!CAUTION]
> **PROIBIÇÃO DE CONTAS REAIS:** Sob nenhuma hipótese utilizar credenciais de treinadores reais, clubes em produção ou dados dos datasets congelados (`GOLD` / `HOLDOUT`).

---

## 4. Manifesto de Execução e Isolamento de Dados Sintéticos

Cada execução de homologação deve gerar um `VqcS35ExecutionManifest` com `runId` criptográfico único (32 caracteres hexadecimais).

### 4.1 Identificadores Únicos por Execução
- **Game ID:** `vqc_s35_game_${runId}`
- **Clip ID:** `vqc_s35_clip_${runId}`
- **Snap ID:** `vqc_s35_snap_${runId}`
- **Raw Observation ID:** `vqc_s35_rawobs_${runId}`
- **Tactical Analysis ID:** `vqc_s35_tac_${runId}`
- **GCS Artifact Ref ID:** `vqc_s35_gcsref_${runId}`
- **Outbox Event ID:** `vqc_s35_outbox_${runId}`
- **Object Lock Key:** `${bucket}__vqc-film/users/${primaryCoachUid}/clips/vqc_s35_clip_${runId}/frame_${runId}.jpg`
- **Deletion Plan ID:** `vqc_s35_del_${runId}`

### 4.2 Caminhos GCS Declarados no Manifesto
- `vqc-film/users/coach_staging_carlos_s35/clips/vqc_s35_clip_${runId}/frame_${runId}.jpg`
- `vqc-film/users/coach_staging_intruder_s35/clips/vqc_s35_clip_${runId}/frame_${runId}.jpg`

---

## 5. Matriz de Homologação em 14 Etapas

| Etapa | Operação | Endpoint / Método | Pré-condição | Resultado Esperado | Critério de Aceite |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | Autenticação | Firebase Auth Staging | Token sintético emitido | Contexto autenticado `uid: coach_staging_carlos_s35` | 200 OK |
| **2** | Criação Game | `POST /api/games` | DTO válido com `targetUnit: DEFENSE` | Documento criado no Firestore com `recordVersion: 1` e ID do manifesto | 201 Created |
| **3** | Upload Clip | `POST /api/clips` & GCS upload | Namespace staging autorizado | Objeto criado com generation persistida | 201 Created |
| **4** | Criação Snap | `POST /api/snaps` | DTO com janela temporal ordenada | `evidenceVersion: 1`, campos `UNKNOWN` (Zero-Fabrication) | 201 Created |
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

## 6. Operações Permitidas vs Operações Desabilitadas

### 6.1 Operações Permitidas
- Criação e atualização transacional estritamente dos documentos associados ao `runId` manifestado.
- Gravação e leitura de frames no bucket de staging dentro do namespace declarado no manifesto.
- Exclusão com verificação de pré-condição (`ifGenerationMatch` e `lastUpdateTime`).

### 6.2 Operações Estritamente Desabilitadas
- **PROIBIDO:** Exclusões amplas por prefixo (`rm -r`, drop collection, scans).
- **PROIBIDO:** Gravações fora do `runId` do manifesto.
- **PROIBIDO:** Qualquer interação com datasets `GOLD` ou `HOLDOUT`.
- **PROIBIDO:** Auto-criação de buckets GCS, service accounts ou alteração de IAM / Security Rules.

---

## 7. Critérios de Interrupção Imediata (Circuit Breakers)

A homologação DEVE ser abortada imediatamente caso ocorra qualquer uma das seguintes condições:
1. **Divergência de Projeto:** `GCP_PROJECT_ID !== analise-de-videos-vqc-staging` ou número diferente de `86434161634`.
2. **Referência à Produção:** Qualquer tentativa de chamada direcionada a `analise-de-videos-vqc` ou número `706973594445`.
3. **Bucket Inexistente ou Inacessível:** Tentativa de escrita quando o bucket staging não está provisionado na nuvem.
4. **Token de Autorização Ausente ou Reciclado:** Ausência de token válido no padrão `VQC-S35-STAGING-AUTH-20261023-*` ou reutilização de token da S2.
5. **Conflito Multitenant:** Qualquer leitura ou alteração de documento sem validação de `ownerId`.
6. **Bypass de Invalidação:** Manutenção de classificações vigentes após mutação de timestamps.
7. **Violação de GCS Precondition:** Exclusão de objeto sem correspondência exata de `generation`.
8. **Violação de Concorrência:** Sobrescrita sem validação de `expectedRecordVersion`.

---

## 8. Procedimento de Cleanup e Auditoria Restrita por Manifesto

O cleanup opera **exclusivamente sobre os IDs do manifesto**, validado via `verifyManifestScopedCleanup`:

```bash
# Execução restrita ao manifesto (Substituir pelo caminho do manifesto gerado)
npx tsx -e "
  import { verifyManifestScopedCleanup } from './server/staging/stagingPreflightService';
  // Valida que apenas os IDs manifestados foram alvos de exclusão e que zero resíduos permanecem
"
```

### Proibição de Comandos Amplos
- **NÃO EXECUTAR:** `gsutil -m rm -r gs://...`
- **NÃO EXECUTAR:** Exclusão por prefixo não ancorado em manifesto.

---

## 9. Protocolo de Autorização do Operador (Uso Único)

Para liberar a execução deste runbook quando os pré-requisitos cloud forem atendidos, o operador humano deve preencher e assinar a autorização com um token fresco e exclusivo:

```text
================================================================================
AUTORIZAÇÃO DE HOMOLOGAÇÃO EM STAGING — VQC S3.5
--------------------------------------------------------------------------------
Operador Responsável: ___________________________________________________________
Matrícula / ID:       ___________________________________________________________
Data e Hora:          ___________________________________________________________
Token de Uso Único:   VQC-S35-STAGING-AUTH-20261023-SINGLE-USE-TOKEN-902
Projeto Alvo:         analise-de-videos-vqc-staging (NÃO PRODUÇÃO)
Número Alvo:          86434161634
Bucket Alvo:          vqc-film-analise-de-videos-vqc-staging (QUANDO PROVISIONADO)

Confirmação dos Requisitos de Segurança:
[ ] Confirmo que a suíte offline passou com 431+ testes aprovados e 0 falhas.
[ ] Confirmo que o projeto destino é EXCLUSIVAMENTE analise-de-videos-vqc-staging.
[ ] Confirmo que analise-de-videos-vqc (produção) está 100% blindado contra acesso.
[ ] Confirmo que nenhum bucket foi criado automaticamente e que o manifesto foi validado.
[ ] Confirmo que nenhum dataset GOLD ou HOLDOUT será modificado.
[ ] Autorizo a execução da matriz de 14 etapas sob escopo restrito por manifesto.

Assinatura:           ___________________________________________________________
================================================================================
```

---

*Fim do Runbook. Status atual mantido: `VQC_S3_5_STAGING_PREFLIGHT_READY` (lógica de isolamento e preflight) e `VQC_S3_5_STAGING_SCOPE_BLOCKED` (escopo live real até provisionamento manual de GCS).*
