# VQC 7.3 S3.5 — Dedicated GCS Staging Infrastructure Contract

**Contrato:** `VQC-S3.5-DEDICATED-GCS-PREP-01`  
**Destino:** Google Cloud Platform Staging Isolado  
**Data:** 2026-10-23  
**Status:** PLANEJADO / PRONTO PARA AUTORIZAÇÃO MANUAL DO OPERADOR (NENHUM RECURSO CRIADO)  

---

## 1. Identificação Imutável do Ambiente

| Atributo | Valor Homologado | Restrição e Blindagem |
| :--- | :--- | :--- |
| **GCP Project ID** | `analise-de-videos-vqc-staging` | **Obrigatório.** Rejeição automática de `analise-de-videos-vqc` (Produção). |
| **GCP Project Number** | `86434161634` | **Obrigatório.** Rejeição automática de `706973594445` (Produção). |
| **Nome do Bucket** | `vqc-film-analise-de-videos-vqc-staging` | Nome globalmente exclusivo em conformidade com o namespace VQC. |
| **Região GCP** | `southamerica-east1` (São Paulo) | **Mesma região** do Firestore Native `(default)`. Zero egress cross-region. |
| **Classe de Armazenamento** | `STANDARD` | Acesso frequente para upload resumable, streaming H.264 e extração de frames. |

---

## 2. Contrato de Segurança e Conformidade do Armazenamento

### 2.1 Uniform Bucket-Level Access (UBLA)
- **Status:** `ENABLED`
- **Justificativa:** Elimina o uso de ACLs legadas por objeto. O controle de acesso é 100% governado por políticas de IAM no nível do bucket, garantindo auditoria uniforme e sem vazamento de permissões individuais.

### 2.2 Public Access Prevention (PAP)
- **Status:** `enforced`
- **Justificativa:** Bloqueia categoricamente qualquer concessão acidental de papéis a `allUsers` ou `allAuthenticatedUsers`. O bucket é estritamente privado.

### 2.3 Política de Criptografia
- **Algoritmo:** Google-Managed Encryption Keys (GMEK) com padrão AES-256.
- **Justificativa:** Fornece criptografia em repouso automática e transparente sem o custo ou a sobrecarga operacional de gerenciar chaves de rotação manuais (CMEK) em ambiente de homologação.

### 2.4 Precondições de Concorrência e Geração GCS
- **Precondição:** `ifGenerationMatch` e `ifMetagenerationMatch`.
- **Invariante VQC S3.3–S3.5:** Nenhuma exclusão ou sobrescrita de objeto é realizada sem correspondência exata do número de geração retornado na assinatura/upload. Previne corrupção por corrida de dados.

### 2.5 Soft Delete e Retenção
- **Política Padrão:** 7 dias de retenção para soft delete (padrão GCS).
- **Limpeza de Testes:** A exclusão de objetos de teste sintéticos utiliza o manifesto de execução (`verifyManifestScopedCleanup`).

### 2.6 Política de Ciclo de Vida (Lifecycle Rules)
- **Regra para Staging:** Exclusão automática de objetos temporários (`vqc-film/users/*/temp/**`) após 7 dias de inatividade.
- **Proteção GOLD/HOLDOUT:** Datasets congelados possuem status `GOLD_PROTECTED` no `s3GcsIntegrityGate` e são imunes a qualquer regra de purga.

---

## 3. Estrutura Canônica de Namespaces de Objetos

O bucket de staging adota a taxonomia de isolamento por UID de treinador autenticado exigida por `server/services/s3GcsIntegrityGate.ts`:

```text
gs://vqc-film-analise-de-videos-vqc-staging/
└── vqc-film/
    └── users/
        ├── coach_staging_carlos_s35/       <-- Namespace exclusivo do Treinador A
        │   └── clips/
        │       └── vqc_s35_clip_<runId>/
        │           ├── source_clip.mp4     <-- Vídeo H.264 original do clipe
        │           ├── frame_<runId>.jpg   <-- Pinned Frame certificado (T=0)
        │           └── dense_pre_snap/     <-- Frames densos de análise temporal
        └── coach_staging_intruder_s35/     <-- Namespace exclusivo do Treinador B (Multitenant)
            └── clips/
                └── vqc_s35_clip_<runId>/
                    └── frame_<runId>.jpg
```

**Regras de Barreira:**
1. Tentativas de acesso ou escrita fora de `vqc-film/users/{authenticatedUid}/` são rejeitadas pelo `s3GcsIntegrityGate` com erro `FORBIDDEN_NAMESPACE`.
2. Path traversal (`..`, `\`, `//`) é rejeitado no portão de entrada.

---

## 4. Matriz de IAM de Menor Privilégio

Para evitar acoplamento de privilégios com o serviço de Firestore existente, a homologação S3.5 utiliza uma service account dedicada:

### 4.1 Identidades Envolvidas
1. **Trabalhador de Storage S3.5 (Dedicado):**  
   `vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com`
2. **Agente Multimodal Vertex AI:**  
   `service-86434161634@gcp-sa-aiplatform.iam.gserviceaccount.com`
3. **Service Account Firestore Legada (Inalterada):**  
   `vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com` (Permanece apenas com `roles/datastore.user`).

### 4.2 Matriz de Papéis Estritamente no Nível do Bucket

| Identidade | Papel no Bucket | Escopo | Finalidade |
| :--- | :--- | :--- | :--- |
| `vqc-s35-storage-worker` | `roles/storage.objectUser` | `gs://vqc-film-analise-de-videos-vqc-staging` | Upload resumable, leitura de streaming para hash e exclusão com precondição |
| `service-86434161634 (Vertex AI)` | `roles/storage.objectViewer` | `gs://vqc-film-analise-de-videos-vqc-staging` | Leitura de frames JPEG via URI `gs://` para inferência Gemini multimodal |

### 4.3 Matriz de Papéis no Nível da Service Account (Keyless V4 Signatures)

| Identidade Alvo | Membro Vinculado | Papel | Finalidade |
| :--- | :--- | :--- | :--- |
| `vqc-s35-storage-worker` | `serviceAccount:vqc-s35-storage-worker` | `roles/iam.serviceAccountTokenCreator` | Assinatura local keyless de URLs V4 (signBlob) sem exportar chaves privadas |
| `vqc-s35-storage-worker` | `user:hygorlessa@gmail.com` | `roles/iam.serviceAccountTokenCreator` | Impersonação segura via ADC local (`s2-gcloud`) |

---

## 5. Política de CORS (Cross-Origin Resource Sharing)

Configuração em [cors-staging.json](file:///c:/Users/hygor/Downloads/vqc/vqc-football-analytics/tools/staging-s35/cors-staging.json):

- **Origens Autorizadas:**
  - `https://analise-de-videos-vqc-staging.web.app` (Firebase Hosting)
  - `https://analise-de-videos-vqc-staging.firebaseapp.com` (Firebase Hosting)
  - `https://vqc-app-86434161634.southamerica-east1.run.app` (Cloud Run Staging)
  - `http://127.0.0.1:4177` (S1 Local Browser Verification Port)
  - `http://localhost:5173` e `http://127.0.0.1:5173` (Vite Preview/Dev)
  - `http://localhost:3000` e `http://127.0.0.1:3000` (Local Node App)
- **Métodos:** `GET`, `HEAD`, `POST`, `PUT`, `DELETE`
- **Cabeçalhos de Resposta Expostos:** `Content-Type`, `Content-Length`, `Content-Range`, `Content-Disposition`, `Range`, `Origin`, `Authorization`, `Location`, `ETag`, `x-goog-resumable`, `x-goog-meta-*`
- **Max Age:** 3600 segundos (1 hora de cache de preflight).
- **Invariante:** Zero wildcards (`*`) permitidos em origens.

---

## 6. Modelo de Custos e Proteção de Orçamento

### 6.1 Tabela de Tarifas GCP (São Paulo - `southamerica-east1`)

| Componente | Tarifa Unitária GCP | Volume em 1 Bateria de Homologação (14 Etapas) | Custo Estimado |
| :--- | :--- | :--- | :--- |
| **Armazenamento STANDARD** | $0.023 por GB / mês | ~100 MB (~0.1 GB) retido por 1 dia | < $0.0001 |
| **Operações Classe A (PUT, POST)** | $0.005 por 1.000 ops | ~50 operações | < $0.0003 |
| **Operações Classe B (GET, HEAD)** | $0.0004 por 1.000 ops | ~250 operações | < $0.0001 |
| **Egress In-Region (GCS -> Cloud Run)** | **$0.00 (Gratuito)** | ~100 MB (mesma região São Paulo) | **$0.00** |
| **Egress Internet (Playback no navegador)** | ~$0.12 por GB | ~50 MB transmitidos para o teste | < $0.0060 |
| **Total Estimado por Bateria:** | — | — | **< R$ 0,05 (~ $0.01 USD)** |

### 6.2 Política de Proteção e Alerta Orçamentário
- Recomenda-se a criação de um Alerta de Faturamento no Google Cloud Billing:
  - **Valor Alvo:** R$ 25,00 / mês.
  - **Limiares de Alerta:** 50% (R$ 12,50), 90% (R$ 22,50) e 100% (R$ 25,00) via notificação por e-mail para `hygorlessa@gmail.com`.
  - Impede qualquer consumo involuntário sem necessidade de interrupção forçada abrupta de serviços críticos.

---

## 7. Estratégia de Rollback e Desativação

Caso o operador humano deseje reverter o provisionamento a qualquer momento:

1. **Esvaziar Objetos de Staging:**
   Executar o script de cleanup por manifesto (`verifyManifestScopedCleanup`), garantindo remoção de todos os resíduos sintéticos.
2. **Remoção do Bucket:**
   ```bash
   gcloud storage rm --recursive gs://vqc-film-analise-de-videos-vqc-staging
   ```
3. **Remoção da Service Account Dedicada:**
   ```bash
   gcloud iam service-accounts delete vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com
   ```
4. **Desvinculação de Billing (Opcional):**
   ```bash
   gcloud billing projects unlink analise-de-videos-vqc-staging
   ```

---

*Fim do Contrato de Infraestrutura. Artefato estritamente descritivo e preparatório. Nenhuma chamada de escrita foi emitida contra a nuvem.*
