# VQC — Auditoria de segurança de dependências (2026-10-20)

Status: **REMEDIAÇÃO DE DEPENDÊNCIAS CONCLUÍDA NA BRANCH DE DESENVOLVIMENTO; STAGING REAL PENDENTE**. Os números abaixo de 12/8/1 alertas são etapas históricas, não o estado atual.
Branch: `feature/vqc-7.3-multimodal-tactical-intelligence`.
Referência de dependências: commit `44a54c043dce5e0562d7217f8f09e1311c0e7853`; `package-lock.json` SHA blob `afa2ba5c35655baad6dc3ab60216f4f5a20f74b1`.
Evidência: [GitHub Actions — auditoria e CI aprovados](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39518330256).
O inventário inicial rodava de forma informativa. Após a remediação do SheetJS, o CI **bloqueia regressões** se `npm audit --json` ou `npm audit --omit=dev --json` retornar qualquer vulnerabilidade.

## Resultado verificável

- Todos os pacotes: **12** vulnerabilidades registradas por pacote afetado: 5 altas, 7 moderadas, 0 críticas.
- Dependências de produção, omitindo dev: **12** (as mesmas 5 altas e 7 moderadas).
- Contagem de pacotes **não** é a contagem de CVEs: as 12 entradas derivam de dependências transitivas e cinco advisories primários identificados no output npm.
- O CI do snapshot passou: `npm test` 281 aprovados, 7 testes com navegador omitidos nesse comando; Python offline 70/70; suíte Chromium opt-in 22/22, lint e build aprovados.
- Nenhuma mudança em `package.json`, `package-lock.json`, código de runtime, mídia, GOLD, HOLDOUT, Firestore, Vertex ou deploy foi realizada por esta auditoria.

## Inventário completo, 12 entradas (npm audit)

| Nome reportado | Versão travada / contexto | Severidade | Vetor/advisory de origem |
| --- | --- | --- | --- |
| `@firebase/firestore` | 4.8.0 | Alta | propaga `@grpc/grpc-js` |
| `@firebase/firestore-compat` | 0.3.53 | Alta | propaga `@firebase/firestore` |
| `@grpc/grpc-js` | 1.9.16 (há também 1.14.5 isolada em `google-gax`) | Alta | GHSA-m9gg-hp2v-232j e GHSA-f596-whhp-79r4 |
| `firebase` | 11.10.0 | Alta | propaga Firestore/compat |
| `xlsx` | 0.18.5 | Alta | GHSA-4r6h-8v6p-xvw6 e GHSA-5pgg-2g8v-p4x9 |
| `@google-cloud/firestore` | 7.11.6 | Moderada | propaga `google-gax` |
| `@google-cloud/storage` | 7.22.0, nested/optional em `firebase-admin`; 8.2.0 direta também presente | Moderada | propaga `retry-request` e `teeny-request` |
| `firebase-admin` | 13.10.0 | Moderada | propaga Firestore/Storage |
| `google-gax` | 4.6.1 | Moderada | propaga `retry-request` / `uuid` |
| `retry-request` | 7.0.2 nested; 9.0.1 no nível raiz | Moderada | propaga `teeny-request` |
| `teeny-request` | 9.0.0 nested; 11.0.1 no nível raiz | Moderada | propaga `uuid` |
| `uuid` | 9.0.1 | Moderada | GHSA-w5hq-g745-h8pq |

Não confundir os pacotes já atualizados em ramos aninhados com a remoção das versões antigas: o lockfile ainda inclui ambas. Alguns pacotes antigos são opcionais e a exposição efetiva exige validação de fluxo em execução.

## Risco real para o VQC

1. **gRPC / Firebase:** `@grpc/grpc-js` 1.9.16 inclui vulnerabilidade de autenticação por certificado em **configurações específicas**, quando `getAuthContext` decide confiança com `requireClientCertificate=false`. **Não há evidência de que o VQC use tal padrão em uma borda exposta**. Mesmo assim, atualizar a cópia antiga é prioridade de segurança; 1.13.6 e 1.14.5 são versões corrigidas segundo o advisory. A cópia aninhada em `google-gax` já é 1.14.5, mas a cópia raiz não.
2. **`xlsx`:** os advisories tratam de prototype pollution e ReDoS no processamento de arquivos manipulados. O código revisado em `server/exports/excelService.ts` **somente cria e escreve** workbooks via `XLSX.utils` e `XLSX.write`; não foi encontrada leitura de XLSX nesse serviço. Portanto, a exploração direta pelas rotas atuais de exportação é menos provável; não equivale a afirmar segurança do pacote. A versão npm 0.18.5 não possui correção publicada nesse registro. A documentação oficial da SheetJS distribui versão 0.20.3 por CDN externo; alternativa é migrar o exportador a outra biblioteca mantida e testada.
3. **`uuid`:** o advisory diz respeito especificamente a buffer e offset passados às APIs `v3/v5/v6`; mera presença do pacote não prova exploração. Versão corrigida 11.1.1 (ou ramos 12.0.1/13.0.1). Troca major em cadeia pode alterar API e resolução CJS/ESM.
4. **Firestore, Firebase Admin, GAX, Storage:** as entradas moderadas são predominantemente **cascatas transitivas** de UUID/teeny/retry. A aplicação usa Firestore e Firebase Admin no backend, portanto este é um caminho operacional importante e upgrades precisam verificar autenticação, transações, revogação de sessão, GCS, URLs assinadas e persistência.

## Remediação proposta, preservando a governança do projeto

**Etapa A (baixa mudança, testar antes de registrar):**
- Em uma branch/worktree isolada, resolver a dependência transitiva `@grpc/grpc-js` para >=1.14.5, via resolução suportada/dedupe ou override **avaliado**. Gerar lockfile pelo npm, não editar manualmente. Confirmar que **todas** as cópias vulneráveis desapareceram com `npm ls @grpc/grpc-js` e `npm audit --omit=dev`.
- Não aceitar cegamente `npm audit fix --force`. O resultado atual do npm chega a propor `firebase@9.14.0`, downgrade major do SDK `11.10.0`, como `fixAvailable`; isso não é uma recomendação de engenharia para este projeto.

**Etapa B (mudança de integração, testes de compatibilidade):**
- Experimentar `@google-cloud/firestore@9.3.1` e `firebase-admin@14.5.0` juntos, preservando configuração Node 22 e chamadas reais do backend; não promover sem revisão de migração.
- Resolver UUID/transitivas pelas dependências upstream e conferir todos os caminhos `npm ls uuid retry-request teeny-request google-gax`. Evitar override major indiscriminado em dependências de terceiros.
- Para `firebase` browser (11.10.0), confirmar se a versão nova ou um override restrito resolve o gRPC antigo, sem quebrar `firebase/app` ou `firebase/auth`.

**Etapa C (migração do Excel, validação funcional):**
- Escolher entre SheetJS CE oficial >=0.20.3 via distribuição verificada ou substituir o exportador por biblioteca com canal de patches auditável (ex.: ExcelJS). Registrar origem, licença, integridade e manutenção.
- Exigir arquivos XLSX comparáveis com esquema V4 e V5, nomes/ordem de abas, `FIELD_CONFIDENCE`, cabeçalhos, tipos, fórmulas, formatos e conteúdo; abrir as planilhas geradas em um leitor independente.
- Adicionar teste de neutralização de fórmulas em campos de texto controláveis, como proteção separada — não alegar que já existe uma vulnerabilidade comprovada nesse caminho.

**Critérios antes do merge/release:** `npm ci`, `npm run lint`, `npm test`, testes Python, navegador real 22/22 (ou atualizados), `npm run build`, comparação de geração XLSX, verificação de GCS/Firestore/Firebase, `npm audit --omit=dev --json` com residual documentado e inspeção `git diff --check`. Nenhuma mudança em GOLD/HOLDOUT, nenhuma chamada Vertex, nenhum deploy. Os testes offline não substituem homologação de integração real.

## Referências externas

- https://github.com/advisories/GHSA-m9gg-hp2v-232j
- https://github.com/advisories/GHSA-f596-whhp-79r4
- https://github.com/advisories/GHSA-w5hq-g745-h8pq
- https://github.com/advisories/GHSA-4r6h-8v6p-xvw6
- https://github.com/advisories/GHSA-5pgg-2g8v-p4x9
- https://docs.sheetjs.com/docs/getting-started/installation/nodejs/
- https://firebase.google.com/support/release-notes/admin/node

Decisão: **não fazer alterações forçadas de versão durante a fase de inventário**. A implementação da remediação terá commits e gates separados.

## Remediação gRPC — etapa aplicada e verificada (2026-10-20)

**Estado:** `APROVADO EM CI / NÃO HOMOLOGADO EM INTEGRAÇÃO FIREBASE REAL`.

- Versão vulnerável de `node_modules/@grpc/grpc-js`: **1.9.16** → **1.14.5**.
- `package.json` recebeu `"overrides": {"@grpc/grpc-js": "1.14.5"}` no commit `99b01eee0aca83ba4480261a895231b953447fe2`.
- Lockfile produzido por `npm install --package-lock-only --ignore-scripts --no-audit --no-fund`, com SHA de blob Git **`d597ab3180fd933196ad6d7bab1f9a815bfe246d`**, commit `6f853147e908e2584c97be34b86aa906f8d7cf84`. A resolução reexecutada no CI não apresentou diff adicional; `npm ci` passou.
- Resolver do npm moveu o gRPC corrigido para a cópia raiz, removeu duplicidade sob `google-gax`, manteve um `@grpc/proto-loader` próprio e atualizou metadados opcionais/dev do lockfile. Nenhuma alteração de código do backend, frontend, sistema tático ou dados esportivos.
- **Antes:** 12 pacotes reportados, 5 altos, 7 moderados. **Depois:** 8 pacotes reportados, 1 alto, 7 moderados. As quatro entradas altas associadas a `@grpc/grpc-js`, `@firebase/firestore`, `@firebase/firestore-compat` e `firebase` saíram do relatório.
- Evidência: [CI completo verde no commit do lockfile](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39520598026), com `npm ci`, lint, `npm test` (281 aprovados, 7 browser opt-in omitidos nesse comando), 70/70 Python, **22/22 Chromium opt-in** e `npm run build`.
- O workflow temporário `vqc-grpc-lock-preview.yml`, criado apenas para obter uma resolução auditável do npm sem editar lockfiles manualmente, foi removido ao final do marco. O pipeline permanente de inventário não bloqueante permanece.

**Risco residual explícito:** `@firebase/firestore@4.8.0` declara `@grpc/grpc-js: ~1.9.0`. O override **ultrapassa a faixa declarada pelo upstream**, portanto os testes sintéticos e o build não provam compatibilidade de tráfego gRPC ou autenticação em ambiente Firestore/Firebase real. Antes de promover a release, realizar teste de integração permitido, em ambiente staging controlado, cobrindo autenticação, consultas e transações Firestore, revogação de sessão e modos de falha. Não executar Vertex/GCP pagos, tocar GOLD/HOLDOUT ou fazer deploy sem autorização específica.

**Próximo lote:** avaliar separadamente o `xlsx` remanescente (alto) e a cadeia `@google-cloud/firestore` / `firebase-admin` / `google-gax` / `uuid` / `retry-request` / `teeny-request` (7 moderados). Não aplicar `npm audit fix --force`.

## Firestore/gRPC — gate de interoperabilidade com emulador (2026-10-20)

**Estado:** `INTEGRAÇÃO LOCAL COM EMULADOR APROVADA / STAGING-PROD PENDENTE`.

- `@firebase/firestore` declara `@grpc/grpc-js: ~1.9.0`, enquanto o override de segurança fixa **1.14.5**. O conflito de faixa é upstream, inclusive em versões mais recentes do Firebase. Não fazer downgrade automático nem remover o override sem uma alternativa segura.
- O caminho real do VQC servidor é `server/config/gcpConfig.ts` (`GCPConfig.getFirestore()`, `@google-cloud/firestore`); o frontend `src/auth/firebaseClient.ts` usa `firebase/app` e `firebase/auth`. O teste também exerce `firebase/firestore` no Node para cobrir a dependência gRPC transitiva, embora esse não seja um caminho de dados normalmente usado pelo frontend do VQC.
- Adicionado `tests/vqc-firestore-grpc-emulator.test.ts` e workflow `.github/workflows/vqc-firestore-compat.yml`, independente do gate principal: Java 21; Firebase CLI fixado em 15.34.0 via `npm exec`; Firestore Emulator (log: v1.22.0), somente `127.0.0.1:8085`; projeto descartável `demo-vqc-grpc-compat`; ausência de credenciais reais.
- Interoperabilidade validada usando documento sintético entre servidor e Firebase SDK: criar, ler cruzado, atualizar, ler cruzado, transação de servidor, leitura pelo cliente, query por `ownerId`, excluir pelo cliente e confirmar exclusão no servidor. O teste exige `@grpc/grpc-js@1.14.5` e conexão loopback. Emulador encerrado após a execução.
- **Evidência exata:** [Firestore emulator gate 1/1 aprovado, 0 falhas](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39526679925); [VQC Branch Verification aprovado no mesmo SHA `0ace8a6b0061d7cf96740cfe3e03e74f60aa0b83`](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39526679939).
- O teste opcional exige `VQC_RUN_FIRESTORE_EMULATOR_TESTS=1` e `FIRESTORE_EMULATOR_HOST` explícito no loopback; no `npm test` padrão o teste é omitido por desenho, executado efetivamente no workflow de integração.
- O emulador executou com regras abertas padrão **somente na sessão de teste local**; isso **não valida regras de segurança reais**, IAM, login/revogação de sessão Firebase, TLS Cloud Run/Firestore, GCS, failover nem latência/carga. Testar em staging autorizado antes de release; não acessar produção ou serviços pagos durante esta etapa.
- `package.json` e `package-lock.json` permaneceram idênticos ao marco gRPC anterior; os **8 avisos** restantes (1 alto `xlsx`, 7 moderados relacionados a Cloud/UUID) não foram alterados. Nenhuma mídia, GOLD, HOLDOUT ou classificação esportiva foi acessada.

**Decisão:** manter o override `1.14.5` temporariamente, sujeito a reavaliação quando o Firebase upstream corrigir sua faixa; exigir o gate do emulador em alterações de SDK, gRPC ou configuração Firestore, além dos testes gerais. A próxima remediação de dependência pode estudar `xlsx` ou SDKs Google em lotes separados.

## Modernização dos SDKs Google Cloud / Firebase Admin — lote concluído (2026-10-20/21 UTC)

**Estado:** `CI GERAL E FIRESTORE+AUTH EMULADOS APROVADOS / STAGING REAL PENDENTE`.

- `@google-cloud/firestore` de **7.11.6** para **9.3.1** e `firebase-admin` de **13.10.0** para **14.5.0**; versões de topo em `package.json` agora `^9.3.1` e `^14.5.0`. `firebase` cliente permaneceu na família 11 e `@grpc/grpc-js` continua fixado em **1.14.5** por override.
- O **Firebase Admin 14** exige Node.js >=22 e removeu a API de namespaces legados. Em `server/config/gcpConfig.ts`, migramos `admin.initializeApp`/`admin.apps`/`admin.credential` para `firebase-admin/app` (`initializeApp`, `getApps`, `cert`, `applicationDefault`, `App`), preservando credenciais e projeto. Em `server/routes/api.ts` e `server/middleware/authMiddleware.ts`, `app.auth().verifyIdToken` virou `getAuth(app).verifyIdToken` do módulo `firebase-admin/auth`.
- Lockfile foi **regenerado pelo próprio npm** com scripts de instalação desativados, e commitado no blob Git `dfdb3330402aae1cd7dfa968fd88b248b553340b`; reexecução do resolver confirmou diff vazio. Nenhuma versão/integridade foi inventada manualmente. Workflow temporário de resolução `vqc-sdk-lock-preview.yml` será retirado na finalização; o workflow permanente de CI e de emuladores permanece.
- Teste de integração `tests/vqc-firestore-grpc-emulator.test.ts` aumentado para executar em paralelo os **emuladores oficiais locais Firestore e Authentication** (projeto `demo-vqc-grpc-compat`, endereços loopback). Verifica `getAuth` do Admin v14, gera token anônimo local com `firebase/auth`, confirma validação do ID token pelo Admin, rejeita token inválido, e mantém escrita/leitura cruzada, transação, filtro de consulta e exclusão no Firestore.
- **Evidência do código funcional:** [Firestore+Auth emulator gate 1/1, aprovado](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39528536184), [CI geral aprovado](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39528536349): `npm ci`, `npm run lint`, **281/281 Node** (8 opt-in omitidos no comando padrão), **70/70 Python**, **22/22 Chromium opt-in**, `npm run build`.
- Resultado do inventário de dependências pós-migração: de **12** (5 altas/7 moderadas) no baseline inicial para **8** (1 alta/7 moderadas) após gRPC, para **1 alta/0 moderadas/0 críticas** agora. O remanescente **`xlsx@0.18.5`** concentra os advisories SheetJS; segue para próximo lote independente.
- **Limites:** os emuladores não demonstram segurança de configuração real de IAM, regras Firestore, Cloud Run, TLS, GCS, migração efetiva de dados ou carga; login real, refresh/revogação de sessão e operações de produção precisam homologação autorizada de staging. O módulo de autenticação por cookie do VQC não foi exercido em integração real. Não houve deploy, chamada Vertex paga, GOLD/HOLDOUT, processamento de vídeo ou benchmark esportivo.
- PR #1 permanece draft; não realizar merge ou publicação de release antes da homologação de infraestrutura e dos demais gates.

**Decisão:** SDKs modernizados na branch de desenvolvimento com regressões automatizadas verdes; manter emuladores como gate permanente para futuras alterações e preservar o override gRPC até uma solução upstream segura.

## Correção final SheetJS / xlsx — 2026-10-20/21 UTC

**Status:** `CONCLUÍDO EM CI / PRODUÇÃO NÃO HOMOLOGADA`.

- `xlsx` alterado de **0.18.5** do registro npm legado para **0.20.3** do canal oficial SheetJS CE: `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`.
- O lockfile foi **gerado pelo npm, não escrito manualmente**, com URL direta e SHA-512 imutável de integridade: `sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==` (blob Git do lockfile `ac098e62afef02e61de03b2319c338ae0ba6daee`). A regeneração de teste produziu diff vazio e `npm ci` foi aprovado.
- Ambas as vulnerabilidades divulgadas em `xlsx@0.18.5` (GHSA-4r6h-8v6p-xvw6: prototype pollution; GHSA-5pgg-2g8v-p4x9: ReDoS) afetam versões anteriores às correções 0.19.3/0.20.2. A versão 0.20.3 oficial está fora desses intervalos conhecidos. Os riscos originais dependem sobretudo da leitura de planilhas especialmente preparadas; o código VQC revisado **gera** os exports e não lê XLSX nesse serviço.
- Testes **independentes de bibliotecas JavaScript XLSX**: `scripts/vqc-generate-xlsx-fixtures.ts` gera planilhas V4/V5 com dados integralmente sintéticos; `scripts/vqc-verify-xlsx-structure.py` abre o ZIP, lê XML dos worksheets com `xml.etree`, normaliza tipos/células, **recusa fórmulas inesperadas**, confere nomes e sequência das **12 abas V4 / 18 abas V5**, checa textos, números e strings iniciadas em `=` como literais.
- `tests/fixtures/vqc-xlsx-semantics-legacy.json` fixa SHA-256 do conteúdo semântico de **354 células V4 / 461 células V5**, capturado na versão 0.18.5. O exportador 0.20.3 apresentou **os mesmos hashes**, comprovando equivalência semântica célula a célula para o conjunto sintético — não se trata de uma afirmação de equivalência para toda entrada possível.
- **Evidências no SHA com pacote atualizado:** [CI geral aprovado com 0 vulnerabilidades de produção e totais, snapshot XLSX idêntico, 281 testes Node, 70 Python, 22 Chromium, lint e build](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39530923682); [FireStore/Auth emulados aprovados](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39530923685).
- Proteções permanentes: `npm ci` valida integridade do tarball; CI confere origem oficial e hash exatos do pacote; `npm audit` falha o pipeline para novos advisories; CI executa comparação V4/V5 em todos os PRs com alteração na branch. O workflow temporário de resolução via npm foi retirado na finalização.
- **Disponibilidade/reprodutibilidade:** o build depende da disponibilidade do CDN oficial em cache limpo; o SHA-512 reduz risco de conteúdo alterado, mas não garante disponibilidade do host. O próprio SheetJS sugere vendoring do tarball para maior resiliência. Qualquer mudança de domínio, pin, conteúdo, licença ou versão deve ser auditada e submetida ao mesmo gate.
- **Limite explícito:** 0 alertas do npm é evidência de ausência de advisories **conhecidos ao npm naquele snapshot**, não prova ausência total de vulnerabilidades. Recomendado homologar exports V4/V5 com amostras autorizadas em staging, validar abertura em Excel/LibreOffice por equipe responsável, permissões de arquivos/cookies e integração de produção antes do merge/release. Nenhum deploy, mídia privada, GOLD, HOLDOUT, custo Vertex ou benchmark esportivo foi iniciado.

**Resultado histórico da campanha:** 12 alertas (5 altos/7 moderados) → gRPC 8 → SDKs Google/Firebase 1 → **SheetJS 0**. O PR #1 permanece draft e não mesclado.
