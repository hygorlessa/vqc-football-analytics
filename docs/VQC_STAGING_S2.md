# Gate S2 — Firestore sintético: preparação e execução controlada

**Estado:** diagnóstico offline, testes contra emuladores e limites de escrita
implementados no GitHub. **Ainda não executamos escritas no Firebase real.**

Staging: `analise-de-videos-vqc-staging` (número `86434161634`),
banco `(default)`, região `us-central1`, plano Spark.
Produção: `analise-de-videos-vqc` (número `706973594445`), **proibido como alvo**.

## Testes sem custo: emuladores no GitHub

O workflow `VQC S2 Scoped Firestore CRUD Emulator` executa os testes
com `demo-vqc-s2-firestore`, Firestore Emulator e Auth Emulator reais,
carregando o arquivo `firestore.rules` versionado. Testes:

- dois usuários de teste distintos autenticados no emulador;
- inserção administrativa via `DocumentReference.create` (não sobrescreve);
- leitura própria permitida, leitura cruzada e anônima negadas;
- gravação direta de cliente, atualização e exclusão negadas;
- consultas com filtro de `ownerId` e negação de listagem ampla;
- transação por jogo com validação de owner e versão (1 → 2);
- leitura após gravação; exclusão somente dos **dois** documentos sintéticos;
- validação de não existência após cleanup;
- simulação de exceção, com limpeza obrigatória em `finally`;
- rejeição de projetos/números de produção, emulador misturado, credenciais JSON,
  UIDs inseguros e prova de identidade ADC errada.

O job roda **sem credenciais**, sem chamadas aos projetos reais.
CI nunca contém o marcador de autorização de escrita real.

## Identidade administrativa exclusiva do staging

**A configuração desta identidade depende de autorização e operação
do proprietário. Não criamos IAM nem credenciais automaticamente.**

Proposta de conta de serviço:
`vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com`.

- Criar **somente no projeto staging**, sem gerar chaves JSON.
- IAM: `roles/datastore.user` **somente no projeto de staging**;
  não conceder Editor, Owner, Firestore Admin ou permissões em produção.
- Na conta de serviço, permitir impersonation apenas ao operador autorizado
  usando `roles/iam.serviceAccountTokenCreator`. Não conceder essa role
  globalmente a terceiros.
- O papel `roles/datastore.user` tem acesso **amplo aos documentos do
  banco do staging**, não limitado à coleção `games`. O limite de dois
  documentos é aplicado pelo programa e confirmado nos emuladores, **não
  pelo IAM**. Considerar revogar a role após homologação.

Ver documentações oficiais: Firebase Firestore IAM e Google Cloud ADC
com service account impersonation.

## Modo diagnóstico — nenhuma chamada ao Google Cloud

No PowerShell, no repositório principal do Antigravity já sincronizado:

```powershell
npm run s2:firestore:dry-run
```

Este comando mostra exclusivamente o plano sintético. Não lê credenciais
nem acessa Firestore, mesmo que haja projetos/usuários disponíveis.

## Modo REAL — NÃO executar até aprovar IAM e identidade

Depois que o staging tiver a conta acima, permissões IAM revisadas, autenticação
por impersonation configurada e os UIDs **das duas contas exclusivamente de teste
do staging** disponíveis localmente (não enviar ao ChatGPT), o operador poderá
preparar os seguintes valores no terminal:

```powershell
# Somente após a revisão IAM específica de staging:
# gcloud auth application-default login --impersonate-service-account vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com
$env:VQC_ENVIRONMENT = "staging"
$env:GCP_PROJECT_ID = "analise-de-videos-vqc-staging"
$env:GOOGLE_CLOUD_PROJECT = "analise-de-videos-vqc-staging"
$env:GCP_PROJECT_NUMBER = "86434161634"
$env:VQC_S2_USER_A_UID = "<UID DO USUARIO A DO AUTH STAGING>"
$env:VQC_S2_USER_B_UID = "<UID DO USUARIO B DO AUTH STAGING>"
# Somente se houver autorização específica para criar 2 documentos:
# $env:VQC_S2_LIVE_WRITE_CONFIRM = "I_AUTHORIZE_S2_SYNTHETIC_STAGING_WRITES"
# npm run s2:firestore:live
```

**Não execute as duas últimas linhas agora.** Antes delas,
verificar o IAM e a identidade no Google Cloud Console.

A execução live verifica: projeto/número exatos, ausência de emuladores,
ausência de caminhos para chaves JSON, dois UIDs distintos, marcador de
consentimento explícito e **arquivo ADC local do tipo
`impersonated_service_account` apontando para a conta staging**.
Falha antes de construir cliente Cloud se qualquer pré-condição não existir.

Execução live usa explicitamente o projeto de staging, cria no máximo dois
documentos únicos em `games` via `create()`, testa leituras/transações,
e remove exatamente esses documentos com precondition `lastUpdateTime`.
Se a limpeza falhar, retorna `VQC_S2_CLEANUP_FAILED` com IDs sintéticos
para investigação; **não faz bulk delete**, não toca em coleções reais
fora desses caminhos, nem tenta cleanup sem provar a proveniência.

**Limites importantes:** os testes administrativos não demonstram isolamento
via regras para clientes no projeto real, pois IAM/SDK Admin ignoram as regras.
O S1 já comprovou as regras de perfis; S2 deverá posteriormente repetir
as leituras cruzadas de documentos existentes em `games` (no mesmo intervalo
de vida dos documentos sintéticos) com contas A/B reais. A implementação
atual declara esse item PENDENTE. Os testes no emulador já o cobrem.

## Custos, reversão e evidências

O projeto está no Spark. Testes pequenos podem ficar dentro da cota gratuita
do Firestore, mas **não há garantia de custo zero fora das cotas**. O S2 não
ativa Cloud Run, Vertex, GCS ou serviços pagos. As credenciais ADC ficam
somente no ambiente do operador, nunca em GitHub Actions ou no repositório.
Não tocar GOLD/HOLDOUT, vídeos privados nem recursos de produção.

O S2 será considerado homologado no Firestore real apenas após obter
a identidade correta, executar a transação sintética com limpeza e
confirmar leituras cliente A/B sobre jogos existentes, com evidência PASS.

## S2-C: credenciais temporárias verificadas e pré-teste real só de leitura

Em 2026-10-21, o operador confirmou a ativação da IAM Service Account
Credentials API, a ausência de chaves JSON gerenciadas, o papel
`roles/datastore.user` da conta S2 em staging, a ligação direta
`roles/iam.serviceAccountTokenCreator` de sua conta Google **na conta S2**,
a validação estrutural `VQC_S2_ADC_OK`, e emissão de token
`VQC_S2_IMPERSONATION_TOKEN_PASS` (evidências textuais do operador).
**Ainda não há validação do Firestore real nem de gravações reais.**

### Correção essencial de isolamento ADC do Node.js

As versões da biblioteca `google-auth-library` nem sempre descobrem o arquivo
ADC em `CLOUDSDK_CONFIG`, podendo cair no arquivo ADC padrão de outro
projeto. Para eliminar essa ambiguidade, **ambos** os comandos S2 reais
passam ao `@google-cloud/firestore` o `keyFilename` que acaba de ser
verificado como `impersonated_service_account` do staging. Nunca utilizam
a descoberta implícita nem aceitam uma chave JSON de conta de serviço.

### Pré-teste real de leitura (nenhuma escrita)

Execute no **mesmo PowerShell** onde a configuração isolada de ADC
foi validada, após sincronizar o repositório:

```powershell
$env:CLOUDSDK_CONFIG = Join-Path $env:LOCALAPPDATA "VQC\s2-gcloud"
$env:VQC_ENVIRONMENT = "staging"
$env:GCP_PROJECT_ID = "analise-de-videos-vqc-staging"
$env:GOOGLE_CLOUD_PROJECT = "analise-de-videos-vqc-staging"
$env:GCP_PROJECT_NUMBER = "86434161634"
Remove-Item Env:VQC_S2_LIVE_WRITE_CONFIRM -ErrorAction SilentlyContinue
npm run s2:firestore:read-only
```

**PASS esperado:** `VQC_S2_FIRESTORE_READ_ONLY_PASS`.

O cliente faz apenas um `get()` autenticado por Firebase Server SDK em
`games/vqc_s2_readonly_probe_<UUID>`. Se o documento não existe,
o Firestore retorna `exists=false`; isso demonstra conectividade IAM e
capacidade de leitura sem expor documentos de jogos existentes. Não faz
`list()`, queries, create, update ou delete, e não altera dados.
Uma colisão improvável falha com `INCONCLUSIVE` e também não altera nada.

O código de pré-teste rejeita as variáveis de produção, emuladores,
marcadores de aprovação de escrita, perfis ADC padrão ou chaves estáticas.
Um PASS **não confirma permissão de escrita**, nem políticas do
Firebase Client SDK; isso requer etapa futura separada.

**Não execute `s2:firestore:live` após o PASS sem aprovação explícita
para criação e exclusão dos dois documentos sintéticos.**
