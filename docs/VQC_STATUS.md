# VQC — Estado verificável do projeto

**Snapshot de referência:** 2026-10-20. **Branch de desenvolvimento:** feature/vqc-7.3-multimodal-tactical-intelligence. **HEAD-base auditado antes da publicação:** f0c5bbc1269b21898ba78121e831f86104cf69a0.

> Este documento é uma fotografia de engenharia, não uma auditoria live da implantação em nuvem. Consulte git log, GitHub Actions e a versão do código antes de atribuir resultados novos. `package.json` identifica 7.3.0; `metadata.json` e `RELEASE_MANIFEST.json` ainda identificam o pacote 7.2.1; 7.3.3 e 7.3.4 são linhas de desenvolvimento não publicadas.

## Estado atual: VQC 7.3.3 + infraestrutura experimental 7.3.4

| Capacidade | Estado verificável | Limite |
| --- | --- | --- |
| Frontend React: Games, Film Room, QC, Benchmark Center, Advance Scout, Tactical Intelligence, Special Teams, Tendency e Game Plan | Rotas/telas e código presentes em src/ | Tela existente não equivale a fluxo homologado com vídeo real |
| Backend Node/Express, autenticação Firebase, Firestore, GCS e caminho Vertex Gemini | Integrações presentes em server/ | Disponibilidade e custos de produção não verificados neste snapshot |
| Extração canônica do snap | 12 fases em server/services/videoProcessingService.ts | Instante do snap exige confirmação apropriada |
| Motion temporal | Gate em server/analytics/temporalMotionEvidence.ts | Alegações de IA não comprovam deslocamento nem motion |
| Extração densa pré-snap offline | server/analytics/densePreSnapFrames.ts e scripts/extract-dense-pre-snap.ts | JPEGs de 2–15 FPS, até 45; tempo é seek solicitado, não PTS decodificado |
| Contrato de detecções de pessoas | server/analytics/playerDetections.ts | Caixas = candidatos, não identidades |
| Detector offline HOG | scripts/detect-players-offline.py | Inferência real executada em testes sintéticos; não adequado como padrão All-22 |
| Adaptador YOLOX COCO ONNX | Mesmo script, selecionado explicitamente | Requer pesos externos locais/licenciados e saída compatível; sem homologação real |
| Associação multiobjeto conservadora | server/analytics/playerAssociation.ts | Tracklets temporários; abstém em ambiguidades; sem homografia |
| GOLD humano local | scripts/annotate-players-offline.py | Revisão individual; caixas replicadas exigem verificação quadro a quadro |
| Benchmark humano × detector | server/analytics/visualBenchmark.ts, scripts/benchmark-visual-offline.ts | IoU>=0,5, TP/FP/FN, precisão/recall/F1, IoU médio e métricas limitadas de ID switches; não mede tática |
| GOLD humano de trajetórias | `trajectoryGoldSchema.ts` e `annotate-trajectories-offline.py` | Frames posteriores exigem decisão humana; frame 0 é âncora, não evidência independente |
| Runners de tracking offline | MIL, Optical Flow ROI, template multiescala e baselines em `run-trajectory-trackers-offline.py` | Identidade inicializada não é identidade certificada; perdas/abstenções não podem ser imputadas |
| Supervisor multiatleta | Fusão MIL + Flow com política V1/V2 explícita | Experimental; não gera motion/shift nem aprovação tática; replay de decisões não prova acurácia |
| Dataset multiclipes | Registry, intake, ledger, âncora e benchmark estratificado | DEVELOPMENT e artefatos privados fora do Git; grupos correlacionados não podem cruzar splits |
| Controle de linhagem/integridade | Contratos, manifestos e SHA-256 nos scripts offline | Hash íntegro prova bytes, não verdade tática nem ausência de viés humano |

## Compatibilidade Firestore / gRPC — atualização de infraestrutura (2026-10-20)

- gRPC `1.9.16` substituído por `1.14.5` via override npm, reduzindo alertas de dependência de **12** para **8** (de 5 altas/7 moderadas para 1 alta/7 moderadas).
- Teste **independente de integração com Firestore Emulator local**: SDK servidor `GCPConfig.getFirestore()` ↔ SDK JavaScript `firebase/firestore`, com documento sintético, escrita, leitura cruzada, atualização, transação, consulta e exclusão; **1/1 aprovado**, sem serviços reais ou credenciais. [Gate](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39526679925).
- CI geral no mesmo SHA: [aprovado](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39526679939).
- **Limite:** override segue fora da faixa declarada `~1.9.0` do Firestore upstream; testes locais não validam IAM, regras de produção, sessão autenticada, TLS real, deploy ou Cloud Run. Homologação de staging ainda é requisito para release. Veja `docs/VQC_DEPENDENCY_SECURITY_AUDIT_2026-10-20.md`.

## Modernização Firestore/Firebase Admin — etapa de segurança (2026-10-20/21 UTC)

- **Firestore** `7.11.6 → 9.3.1`; **Firebase Admin** `13.10.0 → 14.5.0`, com migração da API antiga para `firebase-admin/app` e `firebase-admin/auth` (Node 22).
- Lockfile refeito e verificado pelo npm, gRPC `1.14.5` mantido. **Vulnerabilidades restantes: 1 alta (`xlsx`), 0 moderadas, 0 críticas**, ante 12 no inventário inicial.
- Firestore Emulator **e Auth Emulator** isolados testaram persistência e transação entre os dois SDKs, emissão local de token anônimo, `verifyIdToken` modular e rejeição de token inválido. [Emuladores aprovados](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39528536184).
- [CI geral aprovado](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39528536349): 281 testes Node aprovados (8 opt-in omitidos no comando padrão), 70 Python, 22 Chromium opt-in, lint e build.
- Limite: **não homologado com banco/Auth reais, IAM/regras, cookies autenticados ou Cloud Run**; o próximo lote de dependência é `xlsx`, separado. Não tocou vídeo, GOLD ou HOLDOUT. Mais detalhes em `docs/VQC_DEPENDENCY_SECURITY_AUDIT_2026-10-20.md`.

## Segurança de dependências — campanha encerrada na branch de desenvolvimento (2026-10-20/21 UTC)

- 12 alertas iniciais (5 altos, 7 moderados) → **0 alertas npm** (`npm audit` total e `--omit=dev`), por meio do gRPC corrigido, Firestore/Firebase Admin modernizados e SheetJS CE 0.20.3 do distribuidor oficial.
- `xlsx` fixado por URL e SHA-512 no `package-lock.json`. Exportações V4 e V5 sintéticas passaram por **comparação integral de conteúdo semântico independente** contra a versão 0.18.5: 12/18 abas e 354/461 células, hashes iguais, sem fórmulas inesperadas.
- [CI completo verde e auditoria zerada](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39530923682); [Auth e Firestore Emulator verdes](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/39530923685). O CI permanente passa a falhar se surgirem advisories novos e verifica versões, origem e hash do tarball.
- **Não equivale a release homologada**: CI sintético não valida ambiente real, IAM/regras, planilhas com dados privados nem infraestrutura de produção. O PR segue draft; nenhum deploy, GOLD, HOLDOUT ou gate esportivo foi executado. Detalhes em `docs/VQC_DEPENDENCY_SECURITY_AUDIT_2026-10-20.md`.

## Última verificação conhecida

No snapshot local de pré-publicação, `npm test` passou com **287 testes**
(280 aprovados e 7 testes de navegador omitidos pelo comando padrão), os testes
Python offline passaram **70/70**, e lint/build concluíram. O gate opt-in executou
os dois arquivos de interface com navegador real e fixtures sintéticas em série:
**22/22 aprovados**, sem skips. Isso não é uma alegação de precisão esportiva
nem substitui um run de CI atrelado ao commit.

Pipeline CI: .github/workflows/vqc-verify.yml.

## Evidência DEVELOPMENT local

Existem artefatos locais de DEVELOPMENT para trajetórias e múltiplos clipes,
incluindo benchmarks e replays pareados de políticas. Eles permanecem fora do
Git. Os documentos públicos registram contratos, comandos sintéticos e limites;
não publicam mídia, GOLD, caminhos do operador, hashes privados nem métricas
como se fossem validação esportiva. O replay V1/V2 usa os mesmos inputs
congelados e mede diferença de decisão/cobertura, não ganho causal de precisão.

## Faltam evidências para as próximas alegações

1. Revisão independente dos artefatos humanos e das oportunidades realmente comparáveis, sem reutilizar referência assistida como GOLD independente.
2. Critérios de aceite congelados antes de qualquer avaliação separada; nenhuma política pode ser selecionada usando dados reservados.
3. Generalização entre sessões/câmeras independentes e tratamento mensurável de oclusões, cruzamentos, perdas e trocas de identidade.
4. PTS decodificado quando necessário; `FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS` continua sendo apenas o seek solicitado.
5. Avaliação separada de identidade e semântica tática. Pixel/NCE/IoU isolados não determinam motion, shift, formação ou função do atleta.
6. Reconciliação formal das versões 7.2.1/7.3.0/7.3.3/7.3.4 antes de regenerar manifests e publicar uma release.

## Política de releases

- O laboratório offline é QUARENTINED / REVIEW_ONLY: não alimenta automaticamente QC/FireStore/Tendency/Game Plan.
- Não executar Vertex pago ou qualquer deploy sem autorização explícita.
- Cada marco precisa de testes unitários, testes adversariais, regressões, e se houver alegação de desempenho esportivo, validação em vídeo real revisado e comparação com baseline.
- Atualize este arquivo ao fechar marcos significativos, com commit, evidências e estado dos riscos (não com métricas presumidas).

Documentação detalhada:
- docs/VQC_7_3_3_COACH_GOLD_BENCHMARK.md
- docs/VQC_7_3_4_TRAJECTORY_GOLD_SPEC.md
- docs/VQC_7_3_4_TRACKING_BENCHMARK.md
- docs/VQC_7_3_4_MULTIATHLETE_SUPERVISOR.md
- docs/VQC_7_3_4_MULTICLIP_DATASET.md
- docs/VQC_7_3_2_PHASE2C_LOCAL_DETECTOR.md
- docs/VQC_7_3_2_PHASE2A_2B_HANDOFF.md
- docs/VQC_7_3_2_INDEPENDENT_TRACKING.md
- docs/VQC_V7_3_MULTIMODAL_TACTICAL_INTELLIGENCE.md
