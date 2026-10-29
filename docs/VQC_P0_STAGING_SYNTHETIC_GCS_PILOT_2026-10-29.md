# VQC P0.5 — Piloto controlado de upload resumable no GCS de staging

**Data:** 2026-10-29. **Estado:** código e testes de isolamento preparados; **não executado contra o GCS real por este assistente**. Esta etapa não ativa Vertex, não implanta Cloud Run e não envia um vídeo do usuário.

## Objetivo e fronteira

Validar, com um vídeo 100% artificial criado no momento, um **upload resumable real** para um único objeto privado do bucket do projeto `analise-de-videos-vqc-staging`, **leitura de retorno do mesmo objeto** com comparação integral SHA-256 e remoção condicionada à sua geração. O código não cria jogo, ClipRecord, SnapMaster, Firestore, conta Google ou inferência.

A P0.4 já comprovou o caminho de 12 frames com FFmpeg, quatro agentes simulados, QC e Scout no emulador. O piloto P0.5 valida **somente a fronteira de armazenamento real**. Não confundir os dois resultados, nem declarar que o fluxo browser→GCS→FFmpeg→Vertex está homologado.

## Segurança implementada

- Projeto exato: `analise-de-videos-vqc-staging`, número `86434161634`. Recusa produção `analise-de-videos-vqc`.
- Bucket deve pertencer ao **mesmo número de projeto**, estar em `southamerica-east1` e ter **Uniform Bucket-Level Access** ativado e **Public Access Prevention** como `enforced`.
- O bucket deve ser um dos nomes permitidos em `server/config/environmentIsolation.ts`. Nunca descobrir automaticamente outro bucket ou aceitar um nome externo arbitrário.
- Credencial somente **ADC com impersonation sem chave**, de uma conta previamente aprovada nesse projeto, armazenada no perfil isolado `%LOCALAPPDATA%\VQC\staging-gcs\application_default_credentials.json`. A biblioteca recebe o caminho exato do ADC verificado; não usa ADC padrão do computador. A conta deve ter o menor privilégio possível no bucket. Nunca enviar a credencial ou tokens ao GitHub/ChatGPT.
- `--plan` **não usa rede**; `--inspect` somente lê metadados; `--apply` exige `VQC_STAGING_GCS_PILOT_CONFIRM=I_AUTHORIZE_ONE_SYNTHETIC_GCS_STAGING_WRITE_AND_DELETE`.
- Um objeto por execução sob `vqc-film/users/P05_SYNTHETIC_STAGING_ONLY/...`; nome UUID novo e teste `ifGenerationMatch:0` impedem sobrescrever conteúdo existente.
- Um MP4 novo de 3 s, menos de 2 MiB, produzido por `ffmpeg` em pasta temporária. Nenhum vídeo real ou GOLD/HOLDOUT é lido.
- `File.save(..., resumable:true)` com verificação CRC32C; um GET verifica o SHA-256 de **todos** os bytes. Leitura e exclusão usam a geração observada do objeto, com precondição de geração na exclusão. Sem `deleteFiles`, listagens amplas, ACL pública ou limpeza de dados de terceiros.
- Falhas ou confirmação ambígua de exclusão produzem **INCONCLUSIVE/FAIL**, nunca sucesso. A área sintética e o UUID devem ser inspecionados pelo operador se uma resposta de rede não confirmar a limpeza.
- Com Soft Delete de 7 dias, **remoção lógica não implica eliminação física imediata**, podendo conservar os bytes e gerar custo de armazenamento por esse período.
- Não prova créditos no Billing, saldo, Cloud Run, permissões do navegador, IAM do Vertex ou precisão tática. Nenhuma chamada ao Vertex é feita.

## Pré-requisitos do operador (não são providos por este script)

1. Ler o commit e os resultados de CI antes de qualquer execução. Sem download de fontes de fora do repositório.
2. Confirmar no Console que o projeto e o bucket pertencem ao staging, revisar custo de operações/armazenamento e o IAM da **conta de serviço já autorizada**. Não criar chave JSON; não ampliar IAM de produção.
3. Se a conta aprovada não possuir `storage.buckets.get`, a inspeção falhará — ajustar a revisão de permissões em processo separado, jamais contornar a leitura de política.
4. Instalar `Node 22+`, dependências com `npm ci`, `ffmpeg` e `ffprobe` locais e o SDK `gcloud` no computador do operador.

## Diagnóstico read-only e plano offline (PowerShell)

Na raiz da branch/commit contendo P0.5:

```powershell
$env:VQC_ENVIRONMENT = "staging"
$env:GCP_PROJECT_ID = "analise-de-videos-vqc-staging"
$env:GOOGLE_CLOUD_PROJECT = "analise-de-videos-vqc-staging"
$env:GCP_PROJECT_NUMBER = "86434161634"

# Substitua pelo nome do bucket de staging obtido pelo Console/gcloud;
# deve coincidir com a allowlist da aplicação.
$env:GCS_BUCKET = "<BUCKET_DO_PROJETO_STAGING>"

npm ci
npx tsx tools/staging-synthetic-gcs-pilot/run.ts --plan
```

Esperado: `VQC_P05_OFFLINE_PLAN_PASS`. Não exige ADC, não lê bucket, não executa ffmpeg, não tem custo de nuvem.

Para a inspeção autenticada, **somente após a autorização/validação de impersonation da conta de serviço do staging**:

```powershell
$env:CLOUDSDK_CONFIG = Join-Path $env:LOCALAPPDATA "VQC\staging-gcs"
$env:VQC_STAGING_PILOT_SERVICE_ACCOUNT = "<CONTA_APROVADA>@analise-de-videos-vqc-staging.iam.gserviceaccount.com"

# Configuração do gcloud/ADC deve ser feita pelo operador autorizado no
# perfil isolado, mediante impersonation. Não usar JSON de chave privada.
# gcloud auth application-default login --impersonate-service-account $env:VQC_STAGING_PILOT_SERVICE_ACCOUNT

npx tsx tools/staging-synthetic-gcs-pilot/run.ts --inspect
```

Esperado: `VQC_P05_STAGING_GCS_INSPECT_PASS`. Se falhar, **não execute --apply**. **Nunca cole conteúdo do ADC, refresh token ou URL de upload**.

## Execução opt-in de escrita sintética (após INSPECT PASS e custo autorizado)

```powershell
$env:VQC_STAGING_GCS_PILOT_CONFIRM = "I_AUTHORIZE_ONE_SYNTHETIC_GCS_STAGING_WRITE_AND_DELETE"
npx tsx tools/staging-synthetic-gcs-pilot/run.ts --apply
Remove-Item Env:VQC_STAGING_GCS_PILOT_CONFIRM -ErrorAction SilentlyContinue
```

Sucesso exige o marcador `VQC_P05_STAGING_GCS_RESUMABLE_READBACK_CLEANUP_PASS`, `readbackVerified=true` e `logicalDeleteConfirmed=true`. A saída contém apenas nome do bucket, tamanho e SHA do conteúdo artificial; nenhuma assinatura, URI secreta ou token de acesso.

**Critério de bloqueio:** sem leitura do bucket aprovado, identidade ADC exata, comprovação da exclusão ou configuração Cloud Run não avançamos automaticamente para Vertex pago. Não usar mídia de DEVELOPMENT sem custódia revisada. O script P0.5 e o procedimento de Vertex em `docs/VQC_P0_STAGING_VERTEX_ACTIVATION_2026-10-29.md` são **gates independentes**.

## Próxima etapa após piloto real

Executar no staging um upload navegador autenticado com os dois usuários de teste, confirmar o `ClipRecord` e extração dos 12 frames no ambiente real, depois testar a disponibilidade do Vertex apenas sob o teto mensal e política/ledger assinados. A etapa paga precisa de aceite operacional e observabilidade de cobranças; não é disparada pela P0.5.
