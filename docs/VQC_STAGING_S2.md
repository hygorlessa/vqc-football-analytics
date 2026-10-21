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
