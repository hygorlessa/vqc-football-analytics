# VQC — Estado verificável do projeto

**Snapshot de referência:** 2026-10-20. **Branch de desenvolvimento:** feature/vqc-7.3-multimodal-tactical-intelligence. **HEAD-base auditado antes da publicação:** f0c5bbc1269b21898ba78121e831f86104cf69a0.

> Este documento é uma fotografia de engenharia, não uma auditoria live da implantação em nuvem. Consulte git log, GitHub Actions e a versão do código antes de atribuir resultados novos. `package.json` identifica 7.3.0; `metadata.json` e `RELEASE_MANIFEST.json` ainda identificam o pacote 7.2.1; 7.3.3 e 7.3.4 são linhas de desenvolvimento não publicadas.

## Identidade visual por equipe (2026-10-31, implementação local)

- A interface autenticada usa a cor principal da equipe ativa como paleta primária; cores secundária e de destaque podem ser definidas pelo master em Configurações da equipe.
- A paleta é persistida no documento da equipe e acompanha a troca de equipe ativa. Equipes legadas sem cores adicionais usam a principal como fallback.
- Implementação registrada localmente; compilação, testes e validação visual ainda não foram executados.

## Benchmark VLM v1 — Gemini lendo formação e tipo de jogada (2026-11-10/11, medido)

- **Nível:** TESTADO COM MATERIAL REAL DE DESENVOLVIMENTO (56 jogadas, um rotulador, câmera lateral aberta). Não é VALIDADO POR TREINADOR nem HOMOLOGADO EM VÍDEO REAL.
- **Pergunta:** o modelo gemini-3.1-pro-preview, com um prompt congelado, rotula F1 (geometria de recebedores), F2 (corrida ou passe), F4 (backs) e F5 (alinhamento) melhor que o baseline trivial (A0, rótulo mais frequente)?
- **Resultado:** **nenhum braço foi adotado em nenhum campo gating.** O critério mecânico exigia limite inferior de Wilson do acerto ≥ 0,80, ganho ≥ 0,15 sobre o A0 e erros com confiança alta limitados.

| Campo | A0 (mesmo subconjunto) A1 / A2 | Acerto A1 | Acerto A2 | Veredito |
| --- | --- | --- | --- | --- |
| F1 formação | 0,385 / 0,395 | 0,128 | 0,132 | NÃO ADOTADO |
| F2 corrida/passe | 0,537 / 0,529 | 0,593 | 0,627 | NÃO ADOTADO |
| F4 backs | 0,623 / 0,640 | 0,585 | 0,640 | NÃO ADOTADO |
| F5 alinhamento | 0,774 / 0,760 | 0,774 | 0,720 | NÃO ADOTADO |

- **F1:** 34 de 39 respostas do A1 e 32 de 38 do A2 estavam erradas com confiança HIGH. O modelo respondeu 2x1 para jogadas rotuladas 2x2 (9 vezes no A1, 12 no A2), isto é, contou um receptor a menos. A causa (imagem, prompt ou definição do rótulo) não foi determinada.
- **Rótulos:** F1 teve 16 de 56 jogadas contestadas entre as duas passadas (kappa 0,64) e ficou exatamente no mínimo de 40 avaliáveis; o uso do rótulo 2x1 caiu de 11 para 3 entre as passadas. As contestadas não foram reavaliadas (nota 4).
- **Visões post-hoc (sem veredito):** F1 agrupado em TRIPS/DOUBLES/OTHER deu 0,333 (A1) e 0,500 (A2) contra A0 0,436 e 0,447. Nas 16 contestadas o modelo coincidiu com uma das passadas em poucos casos; N pequeno demais para concluir.
- **Execução:** A1 e A2 rodaram uma vez por jogada (56 cada, 109 chamadas, R$ 27,81, teto R$ 150) no Vertex AI do projeto de staging; abstenções: 2 no A1 e 5 no A2 (falhas de transporte e saídas inválidas). Duas execuções extras de reprodutibilidade não foram feitas.
- **Limites:** um rotulador, um estilo de câmera, F1 no limite de N; o resultado vale para este material e este prompt, não para outros. Nada foi gravado em Film Tagger, SnapMaster, QC, Tendency ou Game Plan. Rótulos, quadros, saídas brutas e vídeos ficam fora do Git.
- **Registros (hashes):** rótulos finais 536b317de211b414d4da5c01141d618a4d7d8df5c87d6fb0a9c652b5cb43f8b8; resultados A0 b8db5a0f3a3613a0fea54b823cd4cc882804e12309f7e30fd3e1c074302f1bfd; resultados A1/A2 35b3574f41a56bd4be5ef9e24f5576b62f8223fe15be49a936734649ffb1fb6c; nota 4 c8d9302d24ae9cb979c14c4c4ced509b447e4e5c36e6acb57e187d6930e9c9a5. Os documentos de pré-registro e os resultados ficam no repositório de laboratório local (VQC-tools), fora deste Git.
- **Consequência:** a saída do modelo para esses campos não deve ser mostrada ao treinador como sugestão. Uma nova tentativa exige nova pré-registro e decisão prévia do que muda.

## Detectores Apache-2.0 do Hugging Face contra o detector do laboratório (2026-11-11, medido)

- **Nível:** TESTADO COM MATERIAL REAL DE DESENVOLVIMENTO (quatro snaps, D03–D06, um revisor). Não é VALIDADO POR TREINADOR nem HOMOLOGADO EM VÍDEO REAL.
- **Pergunta:** o melhor detector do laboratório (K3: YOLO11m em recortes de 640 px, pesos AGPL-3.0) pode ser trocado por um detector de pesos Apache-2.0 sem perder recall? Candidatos: RF-DETR base (`Roboflow/rf-detr-base`) e D-FINE large (`ustc-community/dfine-large-coco`), pré-treinados em COCO, sem ajuste fino.
- **Método:** mesmo harness, clipes, referências humanas e métricas do benchmark de detector v2. Seleção em D03–D05 reduzidos para jogadores com cerca de 42 px; recall por ponto (centro do tronco dentro de uma caixa), recall por caixa (IoU ≥ 0,5, 22 jogadores no quadro âncora) e guarda de detecções não pareadas dentro do casco da formação (limite 7). Três pré-registros congelados por hash antes de cada execução.
- **Resultado:** **nenhum detector foi adotado.** O RF-DETR superou o K3 em recall nas duas etapas, mas não passou na guarda de detecções extras no clipe de confirmação.

| Etapa | Config | Recall por ponto | Recall por caixa | Extras no casco | Veredito |
| --- | --- | --- | --- | --- | --- |
| Seleção D03–D05 | K3 (YOLO11m, conf. 0,15) | 0,894 | 0,848 | 5,0 | comparador |
| hf-v1, conf. 0,15 | RF-DETR, 3 configs | 0,995–1,000 | 0,939–0,955 | 8,3–28,3 | SEM CONFIG ELEGÍVEL |
| hf-v1, conf. 0,15 | D-FINE, 3 configs | 0,995–1,000 | 0,879–0,909 | 20,0–47,3 | SEM CONFIG ELEGÍVEL |
| hf-v2, limiares 0,25/0,35/0,50 | RF-DETR, recortes, conf. 0,25 | 1,000 | 0,955 | 5,7 | SUPERA K3 |
| hf-v2 | RF-DETR, quadro inteiro, conf. 0,25 | 0,914 | 0,864 | 3,7 | elegível (47 ms contra 152 ms do K3) |
| hf-v2 | D-FINE, melhor elegível (recortes, conf. 0,35) | 0,864 | 0,803 | 6,3 | NÃO ALCANÇA K3 |
| Confirmação D06 (uma rodada) | K3 | 0,909 | 14/22 | 11 | comparador |
| Confirmação D06 (uma rodada) | RF-DETR, recortes, conf. 0,25 | 1,000 | 21/22 | 13 | **NÃO CONFIRMADO** |

- **Leitura:** no D06 o RF-DETR passou nos dois critérios de recall e falhou no terceiro, que exigia não ter mais detecções extras que o K3 (13 contra 11). A natureza dessas detecções (árbitros, duplicatas ou falsos positivos) não foi determinada, porque só os 22 jogadores estão anotados.
- **Limites:** um snap por clipe; o limiar 0,25 foi escolhido nos mesmos três snaps em que foi medido (seis configurações por modelo); a redução de escala é mais limpa que filmagem distante real; precisão não é mensurável com as anotações atuais. O D06 fica esgotado para o RF-DETR: nenhum outro limiar pode ser tentado nele.
- **Execução:** local, GPU do operador, sem serviço pago, sem upload, sem treino. HOLDOUT e o manifesto de 56 jogadas do benchmark VLM não foram lidos. Nada foi gravado em Film Tagger, SnapMaster, QC, Tendency ou Game Plan, e `scripts/detect-players-offline.py` não foi alterado.
- **Registros (hashes dos pré-registros):** hf-v1 06efa84dca41d1eb5b9f0774b1aa675a8666786a3827d2ae4ac69097dc0f7306; hf-v2 bb40b506e3653183125c0dfd1eb0aeaef950418012ea7c8195a4aa7e520e79a3; confirmação D06 d3df197064e5a851ed0846d2d49a5c275d675152aadf0a796751524629191120. Pesos: RF-DETR 02ad73fd09f0c241db299eaa9ebb50c166516f18e8f2cb9730f09039172fde2d; D-FINE 4e9d77ba937ab6eb8537b183c1c05372262daaa552e7682d721417042e24a8dc. Documentos, scripts, pesos e resultados ficam no repositório de laboratório local, fora deste Git.
- **Consequência:** o RF-DETR é o candidato Apache-2.0 mais forte, mas não substitui o K3. Decidir exige quadros de filmagem distante de DEVELOPMENT com todas as pessoas anotadas (árbitros incluídos), para que detecções extras virem precisão mensurável, e um novo pré-registro.
- **Recursos de futebol americano no Hugging Face vistos na mesma pesquisa:** AFMOT, SportsTime e SportR são restritos a pesquisa não comercial e com acesso controlado; não servem como dado de treino do produto.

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

## Censo de formação role-agnostic (2026-10-24, local)

- `server/football/formationRules.ts` agora audita o censo completo antes de uma formação ser promovida: momento AT_SNAP, frames citados, contagens esquerda/direita, backfield, estado Empty, subtotais attached/detached e lado de Trips.
- Personnel permanece independente do alinhamento. Um TE attached e um RB flexed contam no lado em que estão alinhados; o primeiro dígito de 21P/20P nunca é copiado para `backfieldEligibleCount`.
- O contrato padrão exige cinco eligíveis não-QB contabilizados uma vez. Total diferente, censo ausente, dupla contagem ou conflito de lado passa a `UNKNOWN`/`CONTESTED`; superfícies jumbo/eligibilidade especial ainda não modeladas também falham fechadas.
- Trips agora preserva as superfícies `3X1/1X3` e `3X0/0X3`; portanto 21P com dois backs ainda no backfield pode continuar Trips quando os três eligíveis externos estão no mesmo lado.
- Film Tagger, Formation Verifier, Tactical Analyst e QC usam o currículo `VQC-7.3.5-ROLE-AGNOSTIC-CENSUS-01-*`; Verifier e QC usam decisões determinísticas que comparam distribuição e lado, sem aceitar apenas igualdade da família ampla.
- Testes sintéticos adversariais cobrem 21P Trips com RB deslocado + TE attached, 21P two-back 2x1 e 3x0/0x3, 20P/12P, Empty, seis eligíveis por dupla contagem, censo/geometry ausentes, side/component conflicts, frame inválido e divergência esquerda/direita entre agentes.
- **Limite:** isso testa contrato, reconciliação e fail-closed. Não prova que o modelo enxerga corretamente TE/RB em vídeo real. Acurácia visual continua exigindo DEVELOPMENT autorizado, labels cegos de treinador e o benchmark de formação existente; HOLDOUT não foi acessado.

## Citações temporais do Tactical Analyst (2026-10-31, implementação local)

- O prompt do agente foi atualizado para VQC-8.0.1 e exige que intervalos citados usem dois marcos canônicos em ordem cronológica.
- O pipeline descarta citações com marcos fora da lista ou ordem inválida antes de usá-las na proteção de afirmações temporais; a rejeição fica registrada como aviso de linhagem.
- Citações continuam provisórias, declaradas pelo próprio modelo; não comprovam identidade, movimento ou esquema tático. Nenhuma execução com vídeo ou serviço pago foi feita nesta alteração.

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

Atualização local em 2026-10-24: `npm ci`/`npm audit` passaram a reportar **2 advisories altos** publicados para `zod <4.6.6` (direto) e `body-parser <1.20.9` (transitivo), ambos com correção disponível. O estado “0 alertas” acima descreve a data da campanha e não o inventário atual. A atualização de dependências permanece um lote separado desta mudança tática.

## Última verificação conhecida

Em 2026-10-24, após o hardening e a revisão independente do censo de formação, `npm test` passou com
**356 testes** (345 aprovados e 11 opt-in omitidos), `npm run lint` e
`npm run build` concluíram. `npm ci` concluiu com os dois advisories descritos
acima. Nenhum Vertex/GCP, Firestore live, mídia privada, GOLD ou HOLDOUT foi
usado. Esta evidência é de software/sintética, não homologação esportiva.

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
6. ~~Reconciliação formal das versões 7.2.1/7.3.0/7.3.3/7.3.4~~ — feita em 2026-11-03: a versão do produto é uma só, 7.4.0 (`package.json`, lida por `APP_VERSION`; um teste impede divergência). 7.3.2–7.3.5 e 7.4.0-A/B são rótulos de ferramentas offline e contratos, não versões do produto (README, seção Versioning). **Ainda falta**, por decisão do dono: regenerar `RELEASE_MANIFEST.json` (`npm run package:release`) e publicar uma release; o manifesto atual descreve o pacote 7.2.1 de 08/10 e `release:verify` falha contra a árvore atual.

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
## Consolidação da raiz no checkout Git (2026-10-31, local)

- A raiz consolidada foi incorporada ao checkout Git como união aditiva: 164 arquivos divergentes ou ausentes foram copiados; arquivos exclusivos do checkout foram mantidos.
- O pacote agora reúne o censo 7.3.5, ferramentas P7A, superfícies de equipe/playbook/copilot e os recursos offline/S2 que já estavam no checkout.
- Regras Firestore, lockfile, manifestos de release, metadados de pacote, Dockerfile, Cloud Build, README, `.env.example` e wrapper S2 foram mantidos na versão Git. As regras permanecem restritas a leituras do proprietário até revisão específica do acesso por equipe.
- `.env`, dados locais, dependências instaladas, builds e árvores de trabalho paralelas não foram copiados. Os arquivos sobrescritos têm uma cópia de segurança local ignorada pelo Git.
- `git diff --check` passou após a integração. Testes, lint, build, deploy e chamadas de nuvem não foram executados; não houve commit nem push.
