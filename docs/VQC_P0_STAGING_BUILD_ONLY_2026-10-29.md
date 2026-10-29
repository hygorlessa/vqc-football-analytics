# VQC P0.6 — Build-only privado no staging (sem deploy)

**Data:** 2026-10-29. **Status:** implementação e validação de engenharia via CI; **nenhum build remoto pago nem Cloud Run lançado aqui**.

## Provas operacionais recebidas do operador

- Projeto de staging: `analise-de-videos-vqc-staging` (`86434161634`); produção é **outra identidade**, nunca permitida.
- Cloud Build, Artifact Registry, Cloud Run e IAM Credentials APIs habilitadas no staging.
- Docker Artifact Registry `vqc-staging` em `us-central1`, vazio antes do primeiro build.
- Conta de build dedicada `vqc-build-sa@analise-de-videos-vqc-staging.iam.gserviceaccount.com` criada.
- `roles/artifactregistry.writer` concedido **no repositório** `vqc-staging`, e `roles/logging.logWriter` confirmado no **projeto staging**.
- Conta de runtime `vqc-runtime-sa@analise-de-videos-vqc-staging.iam.gserviceaccount.com` criada, mas **ainda sem homologação de IAM e deploy**.
- P0.5 provou via operador o upload resumable de MP4 sintético com SHA-256 de retorno e exclusão lógica condicionada à geração.

## Contrato desta etapa

`cloudbuild.staging.build-only.yaml` é o **único** arquivo de build autorizado para a etapa P0.6. Não use `cloudbuild.yaml`, pois ele executa `gcloud run deploy ... --allow-unauthenticated`.

O novo arquivo:
1. Executa `scripts/validate-cloudbuild-buildonly.cjs` **antes** de iniciar Docker, verificando projeto/número de staging, SHA completo de 40 dígitos, identidade web Firebase staging e marcador de aprovação de custo.
2. Usa **somente** a conta de build dedicada e `CLOUD_LOGGING_ONLY`.
3. Compila o `Dockerfile` original, cujo build executa `npm ci`, `lint`, `test` e `build`.
4. Faz **apenas** `docker push` para `us-central1-docker.pkg.dev/analise-de-videos-vqc-staging/vqc-staging/vqc-app:<SHA40>`. Nunca publica `:latest`, não cria serviço, não gera tráfego e não liga Vertex.
5. Rejeita marcadores runtime de Vertex pago e comandos de deploy em seus testes de regressão.

**Atenção:** a tag SHA fornecida pelo operador não constitui, por si, uma atestação criptográfica do conteúdo de origem. Para reduzir risco, a fonte deve ser um `git archive` do mesmo SHA previamente verificado e de uma árvore sem mudanças. Após o primeiro build, conferiremos o *digest imutável* retornado pelo Artifact Registry. O Dockerfile usa `apt-get` sem pins exatos de pacotes; a imagem ainda não é uma reprodução binária garantida.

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

O operador que submeter o build precisará da permissão `iam.serviceAccounts.actAs` na conta `vqc-build-sa`, normalmente via `roles/iam.serviceAccountUser` concedida **apenas nessa conta**, e autorização para criar builds. A identidade customizada do build poderá precisar ler o bucket de *staging da fonte* que o `gcloud builds submit` usa para upload do código; **não** conceder Storage Admin nem Storage Object Viewer globalmente de antemão. Identifique o bucket de fonte exato quando necessário; nunca use o bucket privado de filmes como destino de build por conveniência.

## Origem segura para um build futuro — NÃO executar ainda

Ao receber autorização separada para um build com custo, criar uma cópia de **apenas os arquivos versionados** no SHA revisado. Não usar `gcloud builds submit .` diretamente a partir de uma pasta com vídeos, dumps ou GOLD privados.

Exemplo de *preparação offline de arquivo* (cria um arquivo tar local, sem Google Cloud):

```powershell
$sha = (git rev-parse HEAD).Trim()
if ($sha -notmatch '^[0-9a-f]{40}$') { throw "SHA invalido" }
if ((git status --porcelain) -ne $null) { throw "Arvore de trabalho nao esta limpa" }
$tar = Join-Path $env:TEMP "vqc-staging-build-$sha.tar"
git archive --format=tar --output="$tar" $sha
if ($LASTEXITCODE -ne 0) { throw "git archive falhou" }
Get-FileHash $tar -Algorithm SHA256
```

**Não iniciar o envio remoto do TAR até**: revisão de fatura/quota do Cloud Build, permissão `iam.serviceAccounts.actAs` do operador, acesso da build SA ao bucket de source, credenciais **web públicas do Firebase staging** revisadas e comando de submit exato separado. O marcador de execução `I_AUTHORIZE_ONE_STAGING_IMAGE_BUILD_WITH_COST` não deve ser reutilizado para outras operações.

O build pode gerar cobrança de CPU, rede, armazenamento e logs; mesmo no projeto com créditos promocionais, **nenhuma garantia de custo zero foi estabelecida**. A ausência de Cloud Run não impede custos do build. A produção, GOLD/HOLDOUT e mídia privada continuam excluídos.

## Pós-build e Cloud Run

1. Verificar SHA da fonte, digest imutável da imagem, logs e custo real da construção.
2. Revisar IAM do `vqc-runtime-sa`, Firestore/GCS, segredo/configuração do Firebase e isolamento.
3. Preparar **deploy privado** em script independente, exigindo autenticação, `--no-traffic`, runtime SA correta, limites finitos, `min-instances=0` e `VQC_VERTEX_PAID_ADMISSION=DISABLED`. **Não usar o arquivo legado que contém `--allow-unauthenticated`.**
4. Validar staging sem tráfego antes de qualquer piloto autenticado; nenhuma inferência paga até política/ledger e cap verificados.
