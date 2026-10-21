# VQC — Auditoria de segurança de dependências (2026-10-20)

Status: **AUDITADO / CORREÇÃO DE DEPENDÊNCIAS AINDA NÃO APLICADA**.
Branch: `feature/vqc-7.3-multimodal-tactical-intelligence`.
Referência de dependências: commit `44a54c043dce5e0562d7217f8f09e1311c0e7853`; `package-lock.json` SHA blob `afa2ba5c35655baad6dc3ab60216f4f5a20f74b1`.
Evidência: [GitHub Actions — auditoria e CI aprovados](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39518330256).
O inventário roda de forma informativa, **não bloqueia CI**, e compara `npm audit --json` com `npm audit --omit=dev --json`.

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
