# VQC — P0.1: baseline de integração e bloqueadores

**Snapshot:** 2026-10-29 (GitHub, somente leitura).  
**Escopo:** inventário de engenharia, não aceite de release nem auditoria live de Cloud Run.  
**Branch deste documento:** `audit/p0-integration-baseline-20261029`, baseada na `main` em `f0625f92ce4d682d9d7b695c4d1d19b01e578ec2`.  
**Repositório:** `hygorlessa/vqc-football-analytics`.  
**Mudança permitida nesta etapa:** documentação e triagem. **Não** mesclar PRs de funcionalidades, implantar, executar inferência paga, ler/modificar HOLDOUT ou modificar GOLD.

## 1. Separar os quatro estados

- **Código existente:** implementação identificada em branch e arquivo; não garante fluxo de usuário funcional.
- **CI aprovado:** testes automatizados no *mesmo SHA*; não certifica vídeo real, Android, permissão real de nuvem ou precisão esportiva.
- **Homologação real:** evidências com operação, identidade e mídias autorizadas, critérios de aprovação e logs; ainda não demonstrada de ponta a ponta para a candidata.
- **Publicado:** imagem/revisão efetiva no Cloud Run e versão de banco verificadas; **não verificado nesta auditoria**. A branch `main` não informa, sozinha, o estado live.

**Regra:** não promover nenhum estado por inferência. Documentar `UNKNOWN` quando a evidência requerida não foi consultada.

## 2. Linha de base imutável: branches e verificações

| Linha | Ref e SHA em 2026-10-29 | Evidência encontrada | Status de promoção |
|---|---|---|---|
| Base principal | `main` — `f0625f92ce4d682d9d7b695c4d1d19b01e578ec2` | Base 7.2.1; README histórico; nenhum estado de deploy provado | Apenas linha principal |
| Núcleo tático 7.3 | PR [#1](https://github.com/hygorlessa/vqc-football-analytics/pull/1), `3a29f8146434...` | [Branch Verification PASS](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39700430022), S1/S2/emuladores | DRAFT, sem merge |
| Integração Film Room e idiomas | PR [#56](https://github.com/hygorlessa/vqc-football-analytics/pull/56), `a162e26f4aab...` | [Branch Verification PASS](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40502360057); [Coach UI Emulator E2E PASS](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40502360283) | DRAFT; dispositivo real e mídia autenticada pendentes |
| Detecção pareada 7.4.0-A | PR [#57](https://github.com/hygorlessa/vqc-football-analytics/pull/57), `d4dee5339e2b...` | [Offline tests PASS](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40552806731) e [Branch Verification PASS](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40552806696) | DRAFT, sem certificação de detector |
| Runner local 7.4.0-B | PR [#58](https://github.com/hygorlessa/vqc-football-analytics/pull/58), `0fd299d0bc12...` | [Branch Verification PASS](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40619735461); [Windows Pilot Safety PASS](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40619735324) | DRAFT; piloto real HOG × YOLOX **não executado** segundo documentação |

No snapshot: **59 branches** retornadas pela primeira página e **55 PRs abertos, todos draft**. Somente PR #1 tem base `main`; os demais incluem uma longa cadeia empilhada. O PR #49 (i18n) partiu do P8, e o PR #56 reconcilia seus 26 caminhos com o Film Room de P8.5. O PR #57 é baseado em #56; #58 é baseado em #57. **Não aplicar merges fora da ordem nem juntar #58 diretamente na main.**

A comparação `main...feature/vqc-7-4-0b-local-visual-pilot-runner` indicou **596 commits ahead / 0 behind**. O endpoint de comparação retornou somente os primeiros **300 arquivos**; **não interpretar isso como inventário completo do diff**. Para revisão exaustiva usar Git local, revisão dos arquivos de risco e análise dos commits de cada PR.

## 3. Matriz executiva de capacidades

| Capacidade | Evidência no código / documentos | O que ainda não está comprovado | Próximo gate |
|---|---|---|---|
| Ingestão, snaps e media processing | `server/services/videoProcessingService.ts`, `server/routes/api.ts` e adaptadores GCS; 12 frames canônicos | Upload completo com vídeo aprovado em staging autorizado e isolamento por usuário | E2E S1/S2 + media runtime |
| Quatro agentes, QC e evidências | PR #1, `server/ai/`, `server/prompts/`, `server/analytics/` | Correção tática em partidas independentes e rastreabilidade integral até relatório | Revisão de afirmações + coorte DEVELOPMENT |
| T=0 e proveniência temporal | Contratos 7.3, `analysisRunId`, `evidenceVersion`, hashes | PTS decodificado preciso; acurácia automática do instante de snap | Teste de linha temporal e decisão coach |
| Formações e terminologia | PRs #2–#3, #39–#42; taxonomia composicional | Cobertura e taxa de acerto em diferentes personnel/alinhamentos/câmeras | Benchmark por campo e revisão coach |
| Down & Distance opcional | PR [#16](https://github.com/hygorlessa/vqc-football-analytics/pull/16) | UX e persistência integradas com sessão real | E2E de edição e ausência de bloqueio à IA |
| Câmera no upload | PR [#19](https://github.com/hygorlessa/vqc-football-analytics/pull/19) e avaliação [#20](https://github.com/hygorlessa/vqc-football-analytics/pull/20) | Precisão por câmera; não supor que cameraState equivale a cameraAngle | Estudo pareado por ângulo |
| Film Room, zoom e rolagem | PRs #48, #50–#54 e #56; docs P8.1–P8.6 | Android físico, toque/pinça/scroll real, URL de mídia autorizada | Aceite visual em desktop + Android |
| EN/PT-BR/ES-MX | PR #49 reconciliado em #56; `docs/VQC_I18N_EN_PTBR_ESMX.md` | Cobertura integral de telas/textos antigos e narrativa histórica | Inventário de strings e inspeção de relatórios |
| Detector de jogadores | HOG/YOLOX offline, revisão de caixas humanas; PRs #57–#58 | Segundo detector com pesos reais, desempenho em vídeo real e generalização | Piloto DEVELOPMENT, depois multi-jogo |
| Trajetórias / identidade | Laboratório 7.3.4, supervisor, anotações e métricas | Identidade confiável, motion/shift, homografia ou papel do atleta | Teste longitudinal estratificado |
| Scout / Tendências / Game Plan | `src/pages/`, `server/analytics/`, `server/exports/` | E2E com dados auditados de filme real e avaliação por coach | Fluxo de ponta a ponta sem claims inventados |
| Controle financeiro Vertex | PRs #25–#36 e docs de reserva, ledger e auditoria; [issue #11](https://github.com/hygorlessa/vqc-football-analytics/issues/11) aberta | Enforcements reais cross-instance, reconciliação financeira e autorização de produção | Auditoria de todas as rotas pagas e simulação adversarial |
| Security / Firestore / Auth | Emuladores S1/S2, auth middleware, regras e docs P7 | IAM real, bootstrap, sessão, signed playback e separação efetiva do staging | Auditoria de superfícies com dois usuários + IAM |
| Staging / Cloud Run | Configuração e scripts, documentação de gates | Revisão live atual, deploy da candidata e rollback operável | Autorização e checklist de rollout |

**Preservações:** os 12 frames canônicos de ingestão são distintos dos quadros pré-snap densos do laboratório; nada de detecção/tracking offline pode entrar automaticamente no `SnapMaster`, QC, scout ou Game Plan. `UNKNOWN`, `CONTESTED` e ausência de evidência devem continuar possíveis.

## 4. P0.2 — bloqueadores que precisam de evidência, não de suposição

| ID | Criticidade | Bloqueador | Ação verificável de fechamento |
|---|---|---|---|
| SEC-01 | CRÍTICA para release | `main` retornou `protected: false` no endpoint branch; enforcement de rulesets **não verificado** | Exigir aprovação manual exata por SHA até controles auditados no GitHub |
| SEC-02 | CRÍTICA para release | PR #1 modifica auth, media sessions, Firestore, Cloud Build e API | Diferença completa e testes adversariais de autorização, expiração e rollback |
| COST-01 | CRÍTICA para inferência paga | [Issue #11](https://github.com/hygorlessa/vqc-football-analytics/issues/11) permanece aberta; a descrição "NOT IMPLEMENTED" foi escrita em snapshot anterior à cadeia #25–#36 | Auditar implementação atual de hard gate por **todas** as rotas e multi-instance; atualizar issue somente com evidência; não presumir nem ausência nem conclusão |
| DATA-01 | CRÍTICA para dados reais | Sem prova de trusted DEVELOPMENT admission, HOLDOUT segregation e Firestore mínimo em runtime da candidata | Auditoria read-only de identidade, custódia, lineage e negative tests |
| UX-01 | ALTA | Android físico e player com autenticação privada não homologados | Checklist de retrato/paisagem, rolagem, zoom e reprodução real |
| AI-01 | ALTA | Não há relatório real concluído HOG vs YOLOX na PR #58 | Preflight com hashes/licença; execução separada e relatório por quadros |
| RELEASE-01 | ALTA | `package.json` na candidata identifica `7.3.0`, mas `metadata.json` e `RELEASE_MANIFEST.json` ainda `7.2.1` | Definir/versionar convenção "versão desenvolvimento x última release"; **não** alterar manifesto antes de empacotar release |
| TRACE-01 | MÉDIA | Graphify com 1.438 nós/2.603 arestas, muitos nomes repetidos, campos de fonte vazios e arestas agregadas | Regenerar grafo a partir do inventário **real de arquivos/imports**, excluindo ruído de skills/artefatos |

## 5. Ordem das próximas correções

1. **P0.1 — este inventário**: fixar baseline, referências, gates e bloqueios no Git; revalidar antes de cada novo ciclo. **Documento criado; revisão/merge documental ainda pendente.**
2. **P0.2 — revisão de risco e integração**: conferir PR #1 e mudanças de fronteira, comparar árvore completa via Git (não só 300 arquivos do compare), testar autenticação, media sessions e todas as rotas Vertex; reconciliar estado da issue #11. **PENDENTE.**
3. **P0.3 — E2E de coach offline**: vídeo sintético, Auth/Firestore Emulator, pipeline e export sem paid inference, assert de owner/provenance. **PENDENTE.**
4. **P0.4 — aceite UI real**: Playwright P8.6 em desktop + Android físico, mídia autorizada, sem Full Audit pago; registrar passes e falhas. **PENDENTE.**
5. **P0.5 — experimento visual**: HOG × YOLOX com DEVELOPMENT previamente revisado, licença e hashes correspondentes; fora do Git e sem HOLDOUT. **PENDENTE.**
6. **P1 — staging**: apenas após signoff de identidade, escopo, orçamento, migração e rollback. **NÃO AUTORIZADO por este documento.**

## 6. Definição de pronto

- **P0.1:** cada capacidade da matriz tem fonte, limite de evidência, gate e referência Git; status de release separado de CI. Este documento **não** promove uma feature.
- **P0.2:** lista completa de mudanças de alto risco, testes negativos e evidências por SHA; sem falhas críticas sem resolução para o escopo de release.
- **P0.3/P0.4:** aceitação por coach observável, inclusive falhas e comportamentos de abstenção, em testes reprodutíveis.
- **P0.5:** métricas descritivas com denominadores e procedência, sem autoativação de detector.
- **P1:** autorização distinta e manifesto de release com commit, imagem digest, migração, financeiro, rollout/rollback comprovado.

## 7. Fontes de engenharia lidas

- `docs/VQC_ARCHITECTURE.md`, `docs/VQC_STATUS.md` (**snapshot antigo de 2026-10-20, não release live**), `docs/VQC_P7G108_INTEGRATION_READINESS.md`.
- `docs/VQC_P8_4_DESKTOP_BROWSER_ACCEPTANCE.md`, `docs/VQC_P8_5_UNIFIED_FILM_ROOM.md`, `docs/VQC_P8_6_DESKTOP_INTEGRATION.md`, `docs/VQC_I18N_EN_PTBR_ESMX.md`.
- `docs/VQC_7_4_0_VISUAL_GROUNDING_PAIRED_DETECTORS.md`, `docs/VQC_7_4_0B_LOCAL_REAL_FILM_PILOT.md`.
- GitHub REST: branches, pull requests, `main`, checks por branch e issue #11, consultados em 2026-10-29.
- Graphify fornecido pelo usuário (HTML agregado). O grafo **não substitui** análise de fonte e chamadas de runtime.

**Guardrail final:** nenhum dado congelado, produção, IAM, GCS, Vertex ou Firestore foi modificado na criação desta referência.
