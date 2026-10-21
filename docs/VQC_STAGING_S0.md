# VQC — Gate S0: isolamento de staging e produção

Status: **IMPLEMENTADO NA BRANCH DE DESENVOLVIMENTO / VALIDAÇÃO REMOTA PENDENTE**.
O S0 é uma proteção **offline** contra erros de configuração, e NÃO significa que Firebase Auth, IAM, Firestore ou GCS de staging já foram testados remotamente.

## Inventário de ambientes

| Ambiente | Projeto Firebase/GCP | Número do projeto | Observações |
| --- | --- | --- | --- |
| Produção — preservar | `analise-de-videos-vqc` | `706973594445` | Não fazer operações de teste |
| Staging — separado | `analise-de-videos-vqc-staging` | `86434161634` | Spark, Firestore em `us-central1`, Auth com dois usuários de teste, aplicativo Web registrado |

App Web staging: `1:86434161634:web:229c86037422f9e5f50fbb`.
Auth domain: `analise-de-videos-vqc-staging.firebaseapp.com`.
O valor exibido pelo console para `storageBucket` **não implica** GCS habilitado. Não executar upload real.

## S0: contratos explícitos

Para um futuro **backend de staging**, definir as variáveis de ambiente **fora do Git**:

```dotenv
VQC_ENVIRONMENT=staging
GCP_PROJECT_ID=analise-de-videos-vqc-staging
GCP_PROJECT_NUMBER=86434161634
GCP_REGION=us-central1
FIREBASE_PROJECT_ID=analise-de-videos-vqc-staging
# Enquanto estivermos no Spark, NÃO definir GCS_BUCKET.
# Não informar GOOGLE_APPLICATION_CREDENTIALS / chave JSON de produção.
```

No **build Vite** da aplicação de staging:

```dotenv
VITE_VQC_ENVIRONMENT=staging
VITE_FIREBASE_PROJECT_ID=analise-de-videos-vqc-staging
VITE_FIREBASE_AUTH_DOMAIN=analise-de-videos-vqc-staging.firebaseapp.com
VITE_FIREBASE_APP_ID=1:86434161634:web:229c86037422f9e5f50fbb
VITE_FIREBASE_API_KEY=<obtida em Settings > General > VQC Staging Web>
# Sem storage operacional no plano Spark:
# VITE_FIREBASE_STORAGE_BUCKET=analise-de-videos-vqc-staging.firebasestorage.app
```

A chave Web do Firebase é um identificador de projeto exposto ao navegador, não uma credencial administrativa; ainda assim, manter valores específicos em cada ambiente. Não inserir contas de serviço, tokens, senhas ou JSON privado no repositório.

`server/config/environmentIsolation.ts` rejeita projeções cruzadas, defaults de produção, número incorreto, aliases GCP, credenciais de outra conta, bucket externo e origem de produção em staging. Os SDKs server verificam o contrato antes de inicializar e o Firebase Web valida sua configuração no bootstrap — inclusive se outra instância Firebase já existir.

**Compatibilidade:** a ausência de `VQC_ENVIRONMENT` continua permitida para testes locais e a aplicação legada em produção, desde que nenhum alvo de staging seja declarado. Esta etapa não altera configuração do projeto de produção existente; a migração para `VQC_ENVIRONMENT=production` e seu endurecimento total exigem homologação.

## Cloud Build e custo

- `cloudbuild.yaml` passa a exigir ambiente explícito e identificar o projeto antes do build/push/deploy. Os antigos defaults de produção `_GCS_BUCKET`, `_PUBLIC_APP_ORIGIN`, `_VITE_FIREBASE_API_KEY`, `_VITE_FIREBASE_AUTH_DOMAIN` e `_VITE_FIREBASE_APP_ID` foram removidos.
- Por padrão, `_VQC_ENVIRONMENT=unset` e ambos os marcadores de autorização de deploy são `false`. Um Cloud Build executado sem configuração passa a **falhar de maneira fechada**.
- Staging só passa pelo preflight de um **futuro** deploy pago com `_VQC_ALLOW_PAID_DEPLOYMENT=true`, depois de migração para Blaze, limite de custo e aprovação específica. Produção exige `_VQC_ALLOW_PRODUCTION_DEPLOYMENT=true`. **Nenhum desses modos foi autorizado nesta tarefa.**
- O script `scripts/validate-cloudbuild-target.cjs` não faz chamadas GCP e os testes são apenas sintéticos. O Cloud Build real ainda não foi validado.
- Os scripts `scripts/provision-gcp.sh` e `.ps1` agora bloqueiam o projeto staging Spark e exigem `VQC_AUTHORIZE_CLOUD_PROVISIONING=YES` antes de qualquer alteração via gcloud.
- `Dockerfile` deixa de carregar valores padrão de produção nos `ARG` Firebase. O build valida a identidade de staging com `scripts/validate-staging-build.ts`.

## Evidências e limites

Testes positivos e negativos sintéticos em `tests/vqc-staging-isolation.test.ts` e `tests/vqc-cloudbuild-target.test.cjs`; integração no workflow `.github/workflows/vqc-verify.yml`, além de lint, suíte Node, testes Python/Chromium e build.

As validações **não** demonstram que as regras Firestore foram publicadas nem que IAM ou Cloud Run reais estão corretos. Firebase Admin e Firestore com permissões IAM elevadas podem ignorar regras do cliente. As permissões efetivas, isolamento de usuários, URLs assinadas e abertura de Excel em aplicativos de terceiros são gates S1–S5 posteriores. O serviço staging permanece no plano Spark, sem provisionar GCS nem Cloud Run.

Não houve chamadas a GCP, escrita de dados, deploy, uso do GOLD/HOLDOUT nem operação paga.

## Próxima etapa segura

1. Conferir o Firestore `(default)` e regras de staging em modo somente leitura.
2. Preparar execução local ou emulador apontando para staging sem credenciais reais no CI e sem reusar Firebase de produção.
3. Testar login e regras negativas para dois usuários de teste com autorização explícita para dados sintéticos de staging; manter isolamento IAM e Cloud Run para etapa posterior.
4. Testar GCS apenas quando um orçamento/plano pago específico for aprovado; exportações V4/V5 podem continuar offline no Spark.
