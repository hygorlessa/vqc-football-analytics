# VQC — Ativação auditável do Vertex no staging (P0)

**Data:** 2026-10-29. **Status:** procedimento de staging implementado em branch, **não executado contra Google Cloud**. A autorização do proprietário foi registrada no chat, mas não é atestado de créditos ou do estado atual da conta.

## 1. Candidato aprovado na engenharia

O PR [#63](https://github.com/hygorlessa/vqc-football-analytics/pull/63) passou no SHA `f46009579e0a32172c36a669f2f922cf475044a0`: Branch Verification e Coach UI Emulator E2E, ambos PASS. O PR foi integrado por squash na **branch de desenvolvimento de PR #62**, commit `f3405232b86a94285749eba0b4c57b396771e730`. **Não há merge na main nem publicação nesse ato.** A revisão da cadeia maior (PR #1 etc.) ainda é independente.

O código permite `MODEL_SMOKE_TEST`, `SINGLE_FRAME_BENCHMARK`, `SCOUT` e `SPECIAL_TEAMS` com identidade derivada da fonte, por janela de dez minutos. Imagens individuais passam pelo preflight de mídia central. Nada disso comprova precisão tática em filme real.

## 2. O que é permitido no staging

- Projeto **único:** `analise-de-videos-vqc-staging` (número `86434161634`).
- Serviço Cloud Run esperado: `vqc-app`, região `us-central1`; SA runtime `vqc-runtime-sa@analise-de-videos-vqc-staging.iam.gserviceaccount.com`.
- **Exigir imagem de aplicativo com tag SHA de commit revisado**, nunca `:latest`. O commit da integração inicial do PR #63 na branch #62 foi `f3405232b86a94285749eba0b4c57b396771e730`. **Merges posteriores podem criar outro SHA:** informe o commit exato que aparece na imagem já implantada, em vez de copiar automaticamente o SHA histórico. O script não implanta a imagem.
- Política Financeira Firestore existente em `vertexBudgetPolicies/staging-gemini-3.1-pro-preview`; ledger existente em `vertexBudgetLedgers/analise-de-videos-vqc-staging_YYYY-MM`, mês UTC atual. **Este procedimento não cria ou edita esses documentos.**
- Teto `ApprovedCapCents` deve ser o mesmo `operatorBudgetCapCents` já aprovado e persistido no ledger, em **centavos de BRL**. O hash da política (SHA-256) deve ter sido aprovado independentemente pelo operador. **Não inventar valores, hashes, preços ou créditos**.
- Verificar previamente no Console o faturamento bruto, créditos promocionais válidos e elegibilidade da API, limites por projeto, e preço do modelo. O comando `gcloud billing projects describe` comprova somente `billingEnabled`, **não créditos, cap de serviço ou saldo**.

## 3. Primeira execução — diagnóstico read-only

No PowerShell local com `gcloud`, `node`, `npm ci` e ADC de staging configurados, a partir da raiz do repositório na branch que contém os scripts:

```powershell
gcloud config set project analise-de-videos-vqc-staging
npm ci
.\ops\staging\enable-capped-vertex.ps1 -ExpectedCommitSha "<SHA40_EXATO_DA_IMAGEM_IMPLANTADA_NO_STAGING>" -ApprovedCapCents <CAP_APROVADO_EM_CENTAVOS> -PolicySha256 "<SHA256_DA_POLITICA_APROVADA>"
```

Os espaços com `<...>` são **parâmetros descritivos, não comandos executáveis**: devem ser substituídos por valores reais da política existente. Com valores ausentes ou incorretos, o script falha. **Sem `-Apply` ele nunca altera Cloud Run.**

Passos internos do preflight:

1. Confirma projeto ativo e número exato, Billing habilitado, serviço existente, imagem/revisão SHA, conta de serviço e identidade de staging das variáveis de ambiente.
2. Faz **duas leituras** no Firestore do staging via ADC local, valida os esquemas, preço aprovado (não sintético), SHA pinado, envelope integral de tokens (1.048.576 de entrada, 65.536 de saída/thinking), passivos e teto mensal. Não cria nem apaga documentos.
3. Exibe apenas diagnóstico de capacidade, mês e número de reservas; **não chama Gemini nem prova saldo de créditos**.

Se falhar por `...DEPLOYED_REVISION_UNAVAILABLE` ou `...RUNNING_IMAGE_SHA_MISMATCH`, será necessário primeiro fazer um deploy de staging **separadamente aprovado** da imagem correta com rollback comprovado. **Nunca configurar o serviço de produção para contornar a falta da imagem no staging.**

## 4. Aplicação autorizada — somente após preflight PASS

O operador confirma externamente o cap e o Billing e adiciona:

```powershell
.\ops\staging\enable-capped-vertex.ps1 -ExpectedCommitSha "<SHA40_EXATO_DA_IMAGEM_IMPLANTADA_NO_STAGING>" -ApprovedCapCents <CAP_APROVADO_EM_CENTAVOS> -PolicySha256 "<SHA256_DA_POLITICA_APROVADA>" -Apply -BillingConfirmation "STAGING_BILLING_AND_CAP_VERIFIED"
```

A atualização é **somente** destas variáveis no Cloud Run staging, via `--update-env-vars` (não apaga outras variáveis):

```dotenv
VQC_VERTEX_PAID_ADMISSION=AUTHORIZED_STAGING_ONLY
VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS=AUTHORIZED_STAGING_WITHIN_HARD_CAP
VQC_VERTEX_MONTHLY_HARD_CAP_CENTS=<CAP_EM_CENTAVOS>
VQC_VERTEX_PINNED_POLICY_SHA256=<SHA256_DA_POLITICA>
```

A alteração cria uma **nova revisão Cloud Run com `--no-traffic`**, preservando o roteamento atual. O script verifica a configuração no serviço após a alteração; **não** envia requisições ao Vertex, não migra tráfego e não libera HOLDOUT/GOLD. Uma promoção de tráfego exige etapa separada com aceite e rollback.

## 5. Condições que continuam bloqueando inferência paga

- Projeto, modelo, contexto proprietário, versão de evidência, ID de request, mídia autorizada, policy SHA, ledger e teto exatos são obrigatórios.
- Reservas simultâneas apenas até `settledCents + reservedCents + novaReserva <= cap`, de forma transacional. Não existe auto-refund e cobranças desconhecidas continuam integralmente reservadas.
- É preciso usar um conjunto DEVELOPMENT com admissão/custódia verificável. GOLD e HOLDOUT são excluídos. Testes sintéticos **não** provam segurança/qualidade de inferência paga em cenário real.
- Rate limits em memória não substituem quota cross-instance; políticas de preço/Cloud Billing e IAM precisam ser auditadas.
- O mecanismo de desligamento de emergência é `gcloud run services update vqc-app --region=us-central1 --project=analise-de-videos-vqc-staging --update-env-vars=VQC_VERTEX_PAID_ADMISSION=DISABLED,VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS=DISABLED`. O controle de tráfego/rollback para uma revisão anterior deve ser estabelecido no rollout operacional.
- **Cloud Build atual usa `--set-env-vars` no deploy**: um deploy posterior pode limpar estas flags e voltar ao comportamento fail-closed. Reexecutar preflight depois de qualquer deploy; não presumir persistência.
- Staging sem Cloud Run, Billing desabilitado, sem política/ledger pinados ou sem ADC autorizado: **fail closed**; não improvisar credenciais.

## 6. Estado deste documento

Somente código da ferramenta e documentação foram alterados via GitHub. O assistente **não possui conexão de administração Cloud Run/Billing** nesta sessão; nenhum comando `gcloud` remoto foi executado. Para marcar o gate "STAGING CONFIG PREPARADA SEM TRÁFEGO", obter a saída do script `VQC_STAGING_VERTEX_CONFIG_APPLIED_AND_VERIFIED`, o identificador da nova revisão e o registro de mudança, sem compartilhar tokens/segredos.
