# VQC P0.6 — Build-only privado no staging (sem deploy)

**Data:** 2026-10-29. **Status:** implementação e validação de engenharia via CI; **nenhum build remoto pago nem Cloud Run lançado aqui**.

## Provas operacionais recebidas do operador

- Projeto de staging: `analise-de-videos-vqc-staging` (`86434161634`); produção é **outra identidade**, nunca permitida.
- Cloud Build, Artifact Registry, Cloud Run e IAM Credentials APIs habilitadas no staging.
- Docker Artifact Registry `vqc-staging` em `us-central1`, vazio antes do primeiro build.
- Conta de build dedicada `vqc-build-sa@analise-de-videos-vqc-staging.iam.gserviceaccount.com` criada.
- `roles/artifactregistry.writer` concedido **no repositório** `vqc-staging`, e `roles/logging.logWriter` confirmado no **projeto staging**.
- Conta de runtime `vqc-runtime-sa@analise-de-videos-vqc-staging.iam.gserviceaccount.com` criada, mas **ainda sem homologação de IAM e deploy**.
- Bucket exclusivo de fonte `vqc-build-source-analise-de-videos-vqc-staging` validado em `us-central1`, UBLA + PAP enforced e Soft Delete desativado; `vqc-build-sa` com `roles/storage.objectViewer` nesse bucket.
- Firebase Web app do staging conferido pelo operador. Seu `storageBucket` padrão é `analise-de-videos-vqc-staging.firebasestorage.app`; o bucket privado `vqc-film-analise-de-videos-vqc-staging` é **separado e não deve ser usado como default do SDK Web**.
- P0.5 provou via operador o upload resumable de MP4 sintético com SHA-256 de retorno e exclusão lógica condicionada à geração.

## Contrato desta etapa

`cloudbuild.staging.build-only.yaml` é o **único** arquivo de build autorizado para a etapa P0.6. Não use `cloudbuild.yaml`, pois ele executa `gcloud run deploy ... --allow-unauthenticated`.

O novo arquivo:
1. Executa `scripts/validate-cloudbuild-buildonly.cjs` **antes** de iniciar Docker, verificando projeto/número de staging, SHA completo de 40 dígitos, identidade web Firebase staging e marcador de aprovação de custo.
2. Usa **somente** a conta de build dedicada e `CLOUD_LOGGING_ONLY`.
3. Compila o `Dockerfile` com `npm ci`, `lint`, **smoke crítico offline com limite de 180 s** e `build`. A suíte completa `npm test`, testes Python/Chromium e demais controles pertencem ao CI no **mesmo SHA**, que deve estar integralmente PASS antes da autorização remota. Reexecutá-los dentro da imagem consumiu os 1200 s da segunda tentativa.
4. Faz **apenas** `docker push` para `us-central1-docker.pkg.dev/analise-de-videos-vqc-staging/vqc-staging/vqc-app:<SHA40>`. Nunca publica `:latest`, não cria serviço, não gera tráfego e não liga Vertex.
5. Rejeita marcadores runtime de Vertex pago e comandos de deploy em seus testes de regressão.

**Atenção:** a tag SHA fornecida pelo operador não constitui, por si, uma atestação criptográfica do conteúdo de origem. Para reduzir risco, a fonte deve ser um `git archive --format=tar.gz` do mesmo SHA previamente verificado e de uma árvore sem mudanças. Um `.tar` sem compressão **não deve ser usado** no `gcloud builds submit`: a CLI documenta arquivos compactados como `.tar.gz` ou `.zip`. Após o primeiro build, conferiremos o *digest imutável* retornado pelo Artifact Registry. O Dockerfile usa `apt-get` sem pins exatos de pacotes; a imagem ainda não é uma reprodução binária garantida.

## Pré-build: verificações de leitura (ainda SEM build)

Na raiz `VQC-atual`, com branch de desenvolvimento atualizada:

```powershell
git --no-pager log -1 --format="%H"
git status --short --branch

# Verificação IAM da conta de build (somente leitura)
gcloud iam service-accounts get-iam-policy "vqc-build-sa@analise-de-videos-vqc-staging.iam.gserviceaccount.com" --project="analise-de-videos-vqc-staging" --format="json(bindings)"

# Verificação do papel Writer no repositório (somente leitura)
gcloud artifacts repositories get-iam-policy vqc-staging --location=us-central1 --project=analise-de-videos-vqc-staging --format="json(bindings)"
```

O operador que submeter o build precisará da permissão `iam.serviceAccounts.actAs` na conta `vqc-build-sa`, normalmente via `roles/iam.serviceAccountUser` concedida **apenas nessa conta**, e autorização para criar builds. A identidade customizada do build deve ler apenas o bucket `vqc-build-source-analise-de-videos-vqc-staging` para o qual `gcloud builds submit --gcs-source-staging-dir` apontará; o operador já confirmou a concessão de `roles/storage.objectViewer` somente nesse bucket. Nunca use o bucket privado de filmes como destino de build.

## Origem segura para um build futuro — NÃO executar ainda

Ao receber autorização separada para um build com custo, criar uma cópia de **apenas os arquivos versionados** no SHA revisado. Não usar `gcloud builds submit .` diretamente a partir de uma pasta com vídeos, dumps ou GOLD privados.

Exemplo de *preparação offline de arquivo* (cria um arquivo tar local, sem Google Cloud):

```powershell
$sha = (git rev-parse HEAD).Trim()
if ($sha -notmatch '^[0-9a-f]{40}$') { throw "SHA invalido" }
if ((git status --porcelain) -ne $null) { throw "Arvore de trabalho nao esta limpa" }
$sourceArchive = Join-Path $env:TEMP "vqc-staging-build-$sha.tar.gz"
# O git archive deve receber arquivos aprovados, não o diretório de trabalho.
git archive --format=tar.gz --output="$sourceArchive" $sha
if ($LASTEXITCODE -ne 0) { throw "git archive tar.gz falhou" }
Get-FileHash $sourceArchive -Algorithm SHA256
```

**Não iniciar o envio remoto do TAR.GZ até**: revisão de fatura/quota do Cloud Build, permissão `iam.serviceAccounts.actAs` do operador, acesso da build SA ao bucket de source, credenciais **web públicas do Firebase staging** revisadas e comando de submit exato separado. O marcador de execução `I_AUTHORIZE_ONE_STAGING_IMAGE_BUILD_WITH_COST` não deve ser reutilizado para outras operações.

O build pode gerar cobrança de CPU, rede, armazenamento e logs; mesmo no projeto com créditos promocionais, **nenhuma garantia de custo zero foi estabelecida**. A ausência de Cloud Run não impede custos do build. A produção, GOLD/HOLDOUT e mídia privada continuam excluídos.



## P0.6 — Correção de timeout em 2026-10-30 (prova operacional)

- Build 1 `0071f4ca-a229-41fc-a81c-c4327d417547` falhou nos testes Docker devido ao ambiente Vite/staging misturado ao `npm test`; corrigido no PR #70 sem alterar S0.
- Build 2 `46381a23-ed95-42cb-b8c5-391c1562b4f3` **TIMEOUT 1200 s**, ainda durante a execução da suíte Node (registros indicam testes passando, sem evidência de publicação da imagem). Não aumentar o timeout ou repetir cegamente.
- Novo Dockerfile: valida target staging + `npm run lint` + **somente smoke crítico de isolamento, auth, mídia e Cloud Build** com `timeout 180s`, depois `npm run build`. A remoção do `npm test` completo **não dispensa CI**; o CI continua executando a suíte completa, Python, Chromium e E2E.

### Porta CI antes de todo build remoto (OBRIGATÓRIA, não automatizada no Cloud Build)

O repositório GitHub é **privado**. O Cloud Build NÃO tem acesso a um token GitHub read-only. Portanto, a configuração de build **não verifica criptograficamente o status CI no próprio worker**. O operador e o revisor DEVEM verificar o **SHA exato** e os checks antes de executar qualquer `gcloud builds submit`:

1. `git status --porcelain` vazio; `git rev-parse HEAD` SHA completo, igual ao HEAD da branch `fix/p0-api-500-redaction-20261029`.
2. Em GitHub Actions no commit **já integrado** à branch DEV, confirmar conclusões `success` de `verify`, `isolated-coach-ui` e `parse-powershell-without-executing`. Conferir o hash exato, não nome de branch nem resultado de commit anterior.
3. Empacotar novamente **do SHA conferido** via `git archive --format=tar.gz`; verificar o hash SHA-256 e tamanho do pacote local. A tag de imagem `:<SHA>` não comprova por si mesma a origem do conteúdo.
4. Em um build cobrável, use somente o script de Cloud Build isolado, bucket de origem exclusivo e aprovação de custo **de uma única execução**; parar para inspecionar logs e digest após falha ou sucesso. Não executar builds subsequentes sem nova autorização.

Uma validação CI mecanizada e criptograficamente autenticada no próprio Cloud Build requer **conexão de leitura autorizada ao GitHub privado (ou atestação de CI verificável)**, ainda **não provisionada**. Não interpretar o marcador `_ALLOW_PAID_BUILD` como atestado de CI.

### Evidência de build somente local, sem cloud

O teste `tests/vqc-p06-docker-staging-unit-env.test.ts` exige os seis casos do smoke, o teto de 180 s, a permanência dos argumentos Vite no build final e a ausência de `&& npm test` no Dockerfile. Os testes de segurança continuam funcionando e falhando corretamente se houver alvo de produção. Um `npm test` do CI é obrigatório e permanece inalterado.

## Pós-build e Cloud Run

1. Verificar SHA da fonte, digest imutável da imagem, logs e custo real da construção.
2. Revisar IAM do `vqc-runtime-sa`, Firestore/GCS, segredo/configuração do Firebase e isolamento.
3. Preparar **deploy privado** em script independente, exigindo autenticação, `--no-traffic`, runtime SA correta, limites finitos, `min-instances=0` e `VQC_VERTEX_PAID_ADMISSION=DISABLED`. **Não usar o arquivo legado que contém `--allow-unauthenticated`.**
4. Validar staging sem tráfego antes de qualquer piloto autenticado; nenhuma inferência paga até política/ledger e cap verificados.
