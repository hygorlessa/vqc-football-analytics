# VQC — Estado verificável do projeto

**Snapshot de referência:** 2026-10-14. **Branch de desenvolvimento:** feature/vqc-7.3-multimodal-tactical-intelligence. **Baseline antes dos arquivos de coordenação:** 903b326c8ba89b2eb9ef0555b2ed500f013d09e6.

> Este documento é uma fotografia de engenharia, não uma auditoria live da implantação em nuvem. Consulte git log, GitHub Actions e a versão do código antes de atribuir resultados novos. O package.json ainda identifica a versão 7.3.0; as fases offline 7.3.1–7.3.3 são incrementos de desenvolvimento e não implicam release de produção.

## Estado atual: VQC 7.3.3 / laboratório visual offline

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
| Controle de linhagem/integridade | Contratos, manifestos e SHA-256 nos scripts offline | Hash íntegro prova bytes, não verdade tática nem ausência de viés humano |

## Última verificação conhecida

No baseline citado, o workflow da branch completou com **249 testes TypeScript em 38 suítes** e **11 testes Python**, lint e build bem-sucedidos. Isso não é uma alegação de testes locais no computador do operador nem de precisão esportiva. Novas alterações precisam de novo run atrelado ao commit.

Pipeline CI: .github/workflows/vqc-verify.yml.

## Piloto humano em andamento

A equipe preparou um conjunto de **10 frames pré-snap de desenvolvimento**, com momento T=0 confirmado visualmente e manifesto local SHA-256. O vídeo e GOLD ficam fora do repositório. A interface agora permite copiar **geometria** entre frames estáticos, mantendo status pendente até revisão individual. Não há relatório quantitativo real comprovado nesta fotografia.

## Faltam evidências para as próximas alegações

1. GOLD anotado por treinador, de dados **DEVELOPMENT** e sem exposição anterior às caixas preditas, com integridade e identidade do run conferidas.
2. Relatório JSON/CSV do benchmark real, estratificado por câmera, tamanho e oclusão, acompanhado de revisão de falsos positivos e negativos.
3. Avaliação de pesos YOLOX licenciados com formato compatível; HOG é baseline, não solução final.
4. Medir precisão de associação incluindo pares ausentes, fragmentações e trocas de identidade. Um switchRate baixo com poucos pares comparáveis não basta.
5. Corrigir tempo exato de PTS, compensação de câmera, associações após oclusão e confirmação robusta de atletas antes de inferência temporal futebolística.
6. Definir critérios de aceite **antes** de abrir dados reservados e verificar eventual generalização em conjunto independente que permaneceu intocado durante desenvolvimento.

## Política de releases

- O laboratório offline é QUARENTINED / REVIEW_ONLY: não alimenta automaticamente QC/FireStore/Tendency/Game Plan.
- Não executar Vertex pago ou qualquer deploy sem autorização explícita.
- Cada marco precisa de testes unitários, testes adversariais, regressões, e se houver alegação de desempenho esportivo, validação em vídeo real revisado e comparação com baseline.
- Atualize este arquivo ao fechar marcos significativos, com commit, evidências e estado dos riscos (não com métricas presumidas).

Documentação detalhada:
- docs/VQC_7_3_3_COACH_GOLD_BENCHMARK.md
- docs/VQC_7_3_2_PHASE2C_LOCAL_DETECTOR.md
- docs/VQC_7_3_2_PHASE2A_2B_HANDOFF.md
- docs/VQC_7_3_2_INDEPENDENT_TRACKING.md
- docs/VQC_V7_3_MULTIMODAL_TACTICAL_INTELLIGENCE.md
