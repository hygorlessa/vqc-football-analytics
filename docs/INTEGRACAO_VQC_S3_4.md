# VQC 7.3 — S3.4 Núcleo offline: integração e limites

**Contrato-alvo:** `VQC-S3.4-TACTICAL-LINEAGE-01`  
**Resultado alcançado neste pacote:** `VQC_S3_4_OFFLINE_CORE_TESTED`  
**Não alcançado:** `VQC_S3_4_TACTICAL_LINEAGE_READY` no repositório operacional.

## Base acessível e divergência importante

No GitHub conectado, a branch `feature/vqc-7.3-multimodal-tactical-intelligence` contém `server/db/firestoreRepository.ts`, mas **não contém** o arquivo S3.3 `server/services/hybridStorageService.ts`, reportado como não commitado no checkout Windows. Sem os fontes locais das S3.1–S3.3, não é possível incorporar com segurança as mudanças nas rotas e nos motores reais. Nenhum push/merge/deploy foi realizado. Este pacote contém **código funcional e testes executados**, não um patch já aplicado à aplicação Windows.

## Arquivos entregues

- `server/services/s3TemporalLineage.ts`: transição temporal com verificação UID, revisão esperada, janela temporal, versionamento uma vez, arquivamento de IA/classificações, preservação de revisões humanas, *transactional outbox* de invalidação e idempotência.
- `server/services/s3EvidenceReadGate.ts`: filtro fail-closed de evidências versionadas por Snap para tendências, VPS, Game Plan e XLSX.
- `server/services/s3GcsIntegrityGate.ts`: contratos do provedor GCS, hash SHA-256 incremental, leitura por geração específica, checagem após streaming, validação de namespace, lock lógico por bucket/path/generation e exclusão física desligada por padrão.
- `tests/vqc-s3-4-lineage.test.ts`: 28 casos com **double/mock** transacional e GCS em memória. A suíte não equivale a teste de integração real Firestore/GCS.
- `test-output.txt`: resultado da suíte executada neste ambiente.

## Como testar este pacote isoladamente

Requisitos: Node.js 22.16+ com suporte a `--experimental-strip-types`; TypeScript e `@types/node` para `npm run check`.

```powershell
Set-Location "<pasta-extraida>"
npm test
npm run check
```

O pacote não possui dependência operacional de GCP. Nenhuma credencial é necessária.

## Integração necessária no checkout real (não executada neste pacote)

1. **Proteger o checkout**: antes de copiar arquivos, fazer backup local e registrar `git status` e hashes de S3.1/S3.2/S3.3. Não sobrescrever os arquivos alterados e não commitados.
2. **Adaptar importações TypeScript**: o pacote usa imports `.ts` para rodar nativamente no Node 22; caso o `tsconfig` do VQC não habilite `allowImportingTsExtensions`, substituir os imports dos novos módulos por imports sem extensão, compatíveis com `tsx`/esbuild.
3. **Criar `TemporalStore` Firestore real**: adaptar `runTransaction` e implementar `readSnap`, `readIdempotency`, `writeSnap`, `createArchive`, `createInvalidation`, `createIdempotency`. **TODOS os `tx.get()` antes de `tx.set/update/create`**. Commit atômico do Snap, do histórico, do outbox e da chave idempotente. A serialização para `SnapMaster` real precisa preservar os demais campos sem criar o campo fictício `tacticalFields` em produção; mapear somente os campos táticos realmente dependentes de T=0.
4. **Atualizar `FirestoreRepository.updateSnap`**: chamar `changeSnapTemporalWindow()` dentro do serviço transacional apropriado; exigir `expectedRecordVersion` para edição temporal; transportar `reason` e ator da sessão autenticada. Registrar `CONCURRENCY_CONFLICT` em HTTP 409. Interromper caminhos alternativos que atualizam a janela sem passar pelo redutor.
5. **Implementar outbox persistente**: criar um evento por `(ownerId, snapId, toEvidenceVersion)`. Worker assíncrono atualiza/retira caches, relatórios e índices. O worker deve ser reentrante, idempotente, com retries, DLQ, auditoria e proibição de leitura de GOLD/HOLDOUT de treinamento. O Snap já atualizado **não pode depender do worker** para excluir evidências anteriores: o gate de leitura por `evidenceVersion` precisa atuar imediatamente.
6. **Motor de tendências, vulnerabilidades, Game Plan e Excel**: aplicar `filterCurrentVerifiedEvidence` sobre as evidências (ou uma projeção versionada) **antes de cada agregação/exportação**. Mapear campos/versões reais e cobrir testes do caminho de ponta a ponta. O pacote fornece filtro, mas **não altera automaticamente os motores**.
7. **GOLD/HOLDOUT**: nunca modificar arquivos congelados; preservar arquivos e hashes em arquivo imutável. Referências a versão antiga tornam-se obsoletas e não são consumidas até certificação compatível. Não remover revisões humanas.
8. **Provedor GCS real**: implementar `PinnedGcsProvider` com leitura **de geração específica**, não 'latest', e exclusão que aplique a precondição da mesma geração. A reserva transacional do lock deve abranger todas as referências (ativas, pendentes, arquivadas, GOLD/HOLDOUT), e criação de nova referência deve consultar esse lock **dentro de transação**.
9. **Exclusão física**: manter `VQC_S3_GCS_PHYSICAL_DELETE_ENABLED` **ausente**. A implementação de exemplo contém um desbloqueio exclusivo de staging para demonstrar os guardrails; não o disponibilizar em endpoints até homologação dedicada. Desabilitar o endpoint destrutivo durante a S3.4.
10. **Hash de vídeos**: stream incremental; nunca usar `Buffer` de todo o vídeo. Verificação `bucket/path/generation/hash` consistente. Para garantia end-to-end, retenção/versionamento da geração do objeto é indispensável; checagem antes e depois do stream não elimina, isoladamente, troca entre a última checagem e o commit do Firestore.
11. **UI/FilmRoom e revisão**: mostrar versão da evidência, análises obsoletas, motivo e carimbo de correção; impedir reexportação como vigente até nova validação.
12. **Regressão total**: rodar `npm run lint`, `npm test`, `npm run build`, testes S2/S3.1/S3.2/S3.3/S3.4. Todos os testes que pularem emuladores devem ser explicitamente relatados. Nenhuma operação live até autorização posterior.

## Dependências reais (matriz)

| Alteração | Invalida | Read gate imediato | Outbox/rebuild posterior |
|---|---|---|---|
| `snapMomentSeconds` / T=0 | Frames, boxes, rastreamento, formação, coverages e pressões | Sim | Sim |
| `clipStartSeconds` | Janela de frames, detecções, trajetórias, estatísticas por snap | Sim | Sim |
| `clipEndSeconds` | Pós-snap, trajetória, resultado e artefatos derivados | Sim | Sim |
| Alteração apenas de comentário | Não invalida automaticamente evidência temporal | Não | Não |
| Revalidação da mesma versão | Reabilita apenas itens aprovados, verificáveis e da mesma versão | Sim, por qualidade | Pode atualizar caches |

## Considerações táticas

As métricas que dependem de `coverage`, `front`, `personnel`, `motion`, `pressure` e `formation` de uma evidência temporal obsoleta NÃO entram em: TendencyEngine, VulnerabilityEngine, GamePlanEngine, relatórios Excel V4/V5 e recomendações. A verdade do frame antigo continua no arquivo de auditoria, claramente rotulada como histórica.

## Resultado e critérios remanescentes

**Evidência que existe:** 28 testes offline do pacote, execução TypeScript sem emissão e compilação TypeScript local.

**Ainda falta para S3.4 READY no VQC:** adapter Firestore e GCS ligado à versão exata do código local; endpoints/serviços reais; filtros em todos os motores e exports; testes regressivos completos (baseline anterior reportado: 380 aprovados, 11 ignorados); e auditoria dos guardrails com o código S3.3 não commitado. Sem isso, o gate deve permanecer `VQC_S3_4_INTEGRATION_PENDING`.
