# VQC — Estado verificável do projeto

**Snapshot de referência histórico:** 2026-10-20 (atualizado operacionalmente até 2026-11-25; versão atual do pacote: `7.4.0`). **Branch de desenvolvimento histórica:** feature/vqc-7.3-multimodal-tactical-intelligence. **HEAD-base auditado antes da publicação:** f0c5bbc1269b21898ba78121e831f86104cf69a0.

> Este documento reúne o histórico cronológico de engenharia e revisões de staging. Consulte o final do arquivo para o estado corrente (2026-11-25), bem como `git log` e GitHub Actions. As entradas mais antigas preservam a versão registrada à época (`7.2.1`/`7.3.0`).

## Identidade visual por equipe (2026-10-31, implementação local)

- A interface autenticada usa a cor principal da equipe ativa como paleta primária; cores secundária e de destaque podem ser definidas pelo master em Configurações da equipe.
- A paleta é persistida no documento da equipe e acompanha a troca de equipe ativa. Equipes legadas sem cores adicionais usam a principal como fallback.
- Implementação registrada localmente; compilação, testes e validação visual ainda não foram executados.

## Primeiro deploy do app no Cloud Run de staging (2026-11-16, executado)

- **Nível:** IMPLEMENTADO e publicado no staging; fluxo autenticado **não verificado** na nuvem. Não é HOMOLOGADO EM VÍDEO REAL.
- **Serviço:** `vqc-app`, projeto `analise-de-videos-vqc-staging`, região `southamerica-east1` (a mesma do bucket de filmes e da origem já liberada no CORS), revisão `vqc-app-00001-jwn`, URL `https://vqc-app-86434161634.southamerica-east1.run.app`, acesso público (`--allow-unauthenticated`), concorrência 1, até 5 instâncias, mínimo 0.
- **Imagem:** `us-central1-docker.pkg.dev/analise-de-videos-vqc-staging/vqc-staging/vqc-app:b954d4caab740978ca3f7da96700688fd1b50500`, digest `sha256:291888199a88df54ebc22f45e6831a11bfd13946380667bd9a34d569ba9cd7fa`, Cloud Build `84856cd3-6428-4159-a3fe-cf4a40fb3cbf` com `cloudbuild.staging.build-only.yaml` a partir de `git archive` do commit. CI do mesmo SHA: `verify`, `isolated-coach-ui` e `s1-auth-and-rules` com sucesso.
- **IAM concedido a `vqc-runtime-sa`:** `roles/datastore.user` (projeto), `roles/storage.objectUser` (bucket `vqc-film-analise-de-videos-vqc-staging`) e `roles/iam.serviceAccountTokenCreator` (na própria conta, para URLs assinadas).
- **Variáveis do serviço:** `NODE_ENV`, `VQC_ENVIRONMENT=staging`, `APP_SERVICE_NAME`, `GCP_PROJECT_ID`, `GCP_PROJECT_NUMBER`, `GCP_REGION`, `GCS_BUCKET`, `PUBLIC_APP_ORIGIN`, `VQC_USE_FIRESTORE_MEDIA_REVOCATION=true`. Sem `VQC_MEDIA_SESSION_SECRET` (Secret Manager não está habilitado no projeto) e sem as variáveis de admissão paga do Vertex: os agentes de IA respondem recusa.
- **Verificado:** `/api/health` responde `OK`, a tela de login carrega sem erro no console, `/api/games` responde 401 sem token e com token inválido.
- **Não verificado:** login, upload navegador→GCS, ffmpeg, URLs assinadas e reprodução no serviço publicado.
- **Riscos abertos:** o cadastro por e-mail/senha do Firebase Auth do staging está aberto (qualquer pessoa com o link cria conta e pode enviar vídeo ao bucket); o domínio `run.app` não está nos domínios autorizados do Auth, então o login com Google falha; o deploy foi feito por `gcloud run deploy` direto, não pelo `cloudbuild.yaml`, que continua apontando para `us-central1` e outro repositório de imagens.
- **Desfazer:** `gcloud run services delete vqc-app --region=southamerica-east1 --project=analise-de-videos-vqc-staging`.

### Revisão com calendário, página inicial, logo e temas (2026-11-17 UTC)

- **Revisão** `vqc-app-00005-ngc`, imagem `...vqc-app:e88d4a600d3335f5753a3de3c639842b2d8a466a`, digest `sha256:a86ff5306b0ffd4e6f84a17900757999d2b4a910e731fae8280408d04974f684`, Cloud Build `9bf11c4d-5865-43be-b37f-768f4a20bfa4`, CI verde no mesmo SHA. Atualizada só a imagem (`gcloud run services update --image`), as 14 variáveis do serviço foram mantidas.
- **Novo:** temas claro e escuro, página inicial, calendário (coleção `calendarGames`, sem índice composto) e logo opcional da equipe (data URL no registro da equipe, PNG/JPEG/WebP até cerca de 300 KB).
- **Verificado no serviço publicado:** `/api/health` responde `OK`, `/api/calendar` exige login (401) e o bundle servido contém a rota do calendário e o campo da logo. **Não verificado:** login, criação de equipe com logo, calendário e tema claro no ambiente publicado.

### Revisão com o campinho 2D lendo o Film Tagger (2026-11-17 UTC)

- **Revisão** `vqc-app-00006-77v`, imagem `...vqc-app:ed660d58241143402b76a2b55977f0dcb9e6bdf2`, digest `sha256:f5a81afff5e85998a6b5335f64a5e92165ba7d4446515b9f5947660b5aadd074`, Cloud Build `b070d111-7497-451e-b2da-bc6d46fcdaa9`, CI verde no mesmo SHA. Só a imagem mudou; as 14 variáveis foram mantidas.
- **Correção:** o campinho 2D passa a desenhar a formação pelo nome lido (Doubles 2x2 com 10P deixa de aparecer como Empty), o back pelo lado do rótulo ("shotgun offset right") e uma defesa 4-3 sem nickel. O selo "IA & Vídeo Sincronizados" virou "Rótulos da IA e da revisão".
- **Verificado no serviço publicado:** `/api/health` responde `OK` e o bundle servido contém o selo novo. **Não verificado:** a jogada de teste aberta no Film Room publicado (exige login).
- **Limite:** o desenho continua sendo um modelo por formação, não a posição real dos jogadores; lado de força e frente não lidos ainda caem em direita e Over.

### Complementos do mesmo dia (2026-11-17 UTC)

- **Índices do Firestore:** `firebase deploy --only firestore:indexes` no staging. Sem o índice de collection group `memberships.userId`, `GET /api/me/teams` respondia 500 logo após o login. As regras não foram alteradas.
- **Vertex pago ligado, sem nenhuma chamada feita:** revisão `vqc-app-00002-jdz` com `VQC_VERTEX_PAID_ADMISSION=AUTHORIZED_STAGING_ONLY`, `VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS=AUTHORIZED_STAGING_WITHIN_HARD_CAP`, `VQC_VERTEX_MONTHLY_HARD_CAP_CENTS=150000` e `VQC_VERTEX_PINNED_POLICY_SHA256=c86a625f7f6a343ec0d6419c68b0e4c9e41ad95a4078b01caa5f537a3b1d5838`. O teto de R$ 1.500 foi autorizado pelo dono no chat.
- **Política e registro criados (create-only):** `vertexBudgetPolicies/staging-gemini-3.1-pro-preview` com 1995 e 8977 centavos de BRL por milhão de tokens (entrada e saída, preço de contexto longo de `server/config/flagshipModelPricing.ts`, referência de 2026-10-12, **não conferido contra o preço atual do Google**), envelope integral de tokens e folga de 10%; `vertexBudgetLedgers/analise-de-videos-vqc-staging_2026-11` com teto de 150000 centavos. Reserva por chamada: 2949 centavos, isto é, 50 chamadas no mês (cerca de 12 jogadas auditadas). As reservas não são devolvidas sem conciliação manual, e **dezembro exige um novo registro**.
- **IAM adicional:** `roles/aiplatform.user` para `vqc-runtime-sa`; `roles/storage.objectViewer` no bucket de filmes para o agente de serviço do Vertex (`service-86434161634@gcp-sa-aiplatform.iam.gserviceaccount.com`).
- **Desvio do procedimento:** `ops/staging/enable-capped-vertex.ps1` está fixo em `us-central1` e não foi usado; as variáveis foram ligadas com `gcloud run services update --update-env-vars`, com tráfego direto na nova revisão (sem `--no-traffic`).
- **Segredo do cookie de mídia:** revisão `vqc-app-00003-5tv` com `VQC_MEDIA_SESSION_SECRET` (96 caracteres aleatórios) como variável de ambiente simples, não pelo Secret Manager, que segue desabilitado. Sem ele, o painel de marcação do treinador recebia 401 em `/api/snaps/:id/frames/:n`, porque carrega o quadro por `<img>` e depende do cookie.
- **Desligar a IA:** `gcloud run services update vqc-app --region=southamerica-east1 --project=analise-de-videos-vqc-staging --update-env-vars=VQC_VERTEX_PAID_ADMISSION=DISABLED,VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS=DISABLED`.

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
| Adaptador RF-DETR local (experimental) | Mesmo script, `--backend rfdetr` | Requer torch, transformers e pasta local de pesos safetensors; testado com material sintético; não confirmado em vídeo real, não é o padrão |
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

- **Revisão** `vqc-app-00007-rnh`, imagem `...vqc-app:a38b59206b8d1ae8f8bba913ff4b4a5a67374901`, Cloud Build `7a9445f8-da54-4174-afda-5a17ab8bee56`. Inclui a leitura do alinhamento defensivo pelo Film Tagger (hipótese da IA; implementado e testado com material sintético; **não testado em vídeo real**). Só a imagem foi atualizada. Uma tentativa anterior de `gcloud builds submit .` falhou por substituição inválida antes de construir; enviou o diretório de trabalho ao bucket de build do próprio staging.

- **Revisão** `vqc-app-00008-g5m`, imagem `...vqc-app:ce4f2e91f3c06f31801b5b3ad42854f3f22c77a6`, Cloud Build `b2d220ab-6ae0-4818-bd94-7e5131067e96`. Film Room: marcação de formação do treinador movida para o fim da página e recolhível. Só a imagem foi atualizada.

- **Revisão** `vqc-app-00009-wnl`, imagem `...vqc-app:804a7880f42244b3d3cbb5eb0029b58053bba09b`, Cloud Build `46a2a0b6-cd83-4d4b-a204-05f980dd9b73`. Film Room: botão pequeno 'Refazer Film Tagger' no cabeçalho do snap. Só a imagem foi atualizada.

- **Revisão** `vqc-app-00010-qgh`, imagem `...vqc-app:a8d1910dcf3b337a7e1826ebbc99e770037f6325`, Cloud Build `e40b2b8d-6f57-44c2-88a8-c5584971bcd4`. Divergência Tagger – Verifier vira CONTESTED (sem sobrescrever a leitura do Tagger); o Verifier passa a ver o vídeo do snap e a proposta do Tagger como hipótese. Implementado e testado com material sintético; **não homologado em vídeo real**. Só a imagem foi atualizada.

- **Revisão** `vqc-app-00011-9hk`, imagem `...vqc-app:24f640d68a3de5b10f85d84a7f682173f9f0dc30`, Cloud Build `93fb2d81-c7d5-4a01-aa60-711002ba0a7a`. Login redesenhado, recuperação de senha (Firebase), nome do produto só 'VQC' (sem versão), Coach Pigskin reagindo ao login. Envio real do e-mail de recuperação **não testado**. Só a imagem foi atualizada.

- **Revisão** `vqc-app-00012-l2b`, imagem `...vqc-app:e5dcee3e1f0a218ddf5adc1afe8a13fe24a1b68c`, Cloud Build `352f27ff-d318-4328-826f-9fd5f705353f`. Censo por jogador no Film Tagger e no Formation Verifier; contagens calculadas no código. Implementado e testado com material sintético; **não homologado em vídeo real**; precisão não medida (o conjunto de 56 jogadas segue reservado como teste final). Só a imagem foi atualizada.

- **Revisão** `vqc-app-00013-gbk`, imagem `...vqc-app:f1be592c2b1977b927b96c87a3c57dd348dd637b`, Cloud Build `0a358d29-8fae-4f6d-b292-c461bd62fff8`. Censo e alinhamento defensivo em termos de tela; direção do ataque derivada no código; Verifier cego à leitura do Tagger. Implementado e testado com material sintético; **não homologado em vídeo real**. Só a imagem foi atualizada.

- **Revisão** `vqc-app-00014-czw`, imagem `...vqc-app:531cd1f0b03a614ba0c0e7a256c0a6a4eec4802c`, Cloud Build `4e1b2d52-fd89-4f29-a885-da0f030a5ecd`. Primeira tentativa de build falhou por `ECONNRESET` de rede no `npm ci --omit=dev`; a segunda passou. Inclui o picomatch próprio (`vendor/picomatch-4.0.8-vqc.1.tgz`). Só a imagem foi atualizada.

- **Revisão** `vqc-app-00015-md9`, imagem `...vqc-app:74471c9d86c474adac0c01a1411b41618ebac26a`, Cloud Build `c91eaae7-eb01-49a2-b46f-1f7b8834a34d`. **Modelo dos quatro agentes: `gemini-4-carbon`** (antes `gemini-3.1-pro-preview`). Nova política de gasto `vertexBudgetPolicies/staging-gemini-4-carbon`: teto por milhão de tokens de US$12 (entrada) e US$60 (saída), **não verificados** (preço do Vertex não confirmado), reserva de 9.061 centavos por chamada; hash fixado `4e491b2323523b933b5fdb4f121d24a657f96028fa4b9857029693405252b6bd` (antes `c86a625f7f6a343ec0d6419c68b0e4c9e41ad95a4078b01caa5f537a3b1d5838`). Teto mensal mantido em 150000 centavos. Livro-razão em 2026-11: 117960 reservados e 40 cobranças não conciliadas, restando cerca de 3 chamadas. Reverter: reimplantar a revisão `vqc-app-00014-czw` e voltar o hash antigo. **Chamadas do Gemini 4 Carbon nunca testadas**; o parâmetro de raciocínio e a temperatura do Gemini 4 não foram confirmados.

- **Revisão** `vqc-app-00016-j87`, imagem `...vqc-app:0117dbd6921635987c8b65c32f4fa90417d7e35f`, Cloud Build `3fde9b8d-984c-4a77-8ec8-464807607b5f`. Primeira chamada real do `gemini-4-carbon` (Film Tagger) devolveu resposta vazia: usou os 16384 tokens de saída em raciocínio (31450 tokens de entrada; Cloud Monitoring). Correção: Gemini 4 com `thinkingLevel` LOW e tetos de saída 32768 (Tagger) e 16384 (demais); erros de resposta vazia ou cortada agora citam o limite de tokens. Hash da política e teto mensal inalterados. Qualidade do raciocínio baixo **não medida**.

- **Revisão** `vqc-app-00017-wjk`, imagem `...vqc-app:62b12fd3e6c152c53fc2e72f77232e962b68a59e`, Cloud Build `181ac263-3a44-4165-ab80-804b0e4cafe7`. Padrões de configuração: modelo rápido `gemini-3.8-flash` e modelo de vídeo `gemini-4-hydrogen` (antes `gemini-2.5-flash` nos dois); configurações salvas com o padrão antigo migram uma vez. Nenhum código de agente lê esses dois campos; a trava de gastos aceita só o `gemini-4-carbon`. `gemini-4-hydrogen` nunca foi chamado.

- **Revisão** `vqc-app-00018-zlh`, imagem `...vqc-app:71c7865bd5431e1573020eb2d1faca2683af3c0d`, Cloud Build `b70f416c-3772-4f57-8158-97be5e5982c2`. Resposta 429 do Vertex agora é repetida até 2 vezes (espera de cerca de 10 s e 25 s) dentro da mesma chamada já reservada, nos quatro agentes; ao desistir, o log traz a mensagem do provedor (`VERTEX_429_RETRY` e `VERTEX_429_GIVE_UP`). Causa do 429 não confirmada (suspeita: capacidade compartilhada do `gemini-4-carbon`).

- **Revisão** `vqc-app-00019-2m8`, imagem `...vqc-app:c0386e0aa2a5d1645ae1c7ab97723496fd8657b7`, Cloud Build `64ef7a1f-52b0-4582-b72b-116fb35237ae`. **Modelo dos quatro agentes: `gemini-4-hydrogen`** (antes `gemini-4-carbon`, que devolveu resposta vazia na primeira chamada e depois 429 repetidos). Política `vertexBudgetPolicies/staging-gemini-4-hydrogen`: tetos de US$6 (entrada) e US$30 (saída) por milhão de tokens, **não verificados** (preço lido num agregador: US$1,50 e US$7,50), reserva de 4.531 centavos por chamada; hash fixado `7fcd3df765866c33fd42807d243e9be3ee11a2e3cf412558c748c4f482d48250` (antes `4e491b23…` do Carbon). Teto mensal mantido em 150000. Reverter: reimplantar `vqc-app-00018-zlh` e voltar o hash `4e491b2323523b933b5fdb4f121d24a657f96028fa4b9857029693405252b6bd`. Chamadas do Hydrogen **nunca testadas**.

- **Revisão** `vqc-app-00020-n78`, imagem `...vqc-app:946be0794aa874f4a655de48f1fe04c0c9b5253f`, Cloud Build `3ce8978a-6ecf-485d-93c5-cdbda5fe2244`. Correções após o primeiro teste do `gemini-4-hydrogen`: (1) a lista de jogadores do Tagger era descartada quando listava o center como CENTER/ATTACHED; agora só recebedores e backs fora do backfield são proibidos no centro; (2) um alinhamento defensivo só vale para a rodada de análise em que foi lido (antes, uma leitura antiga de outra rodada continuava desenhada se front e personnel coincidissem). Testado com o formato real da resposta; **homologação no campinho depende de nova rodada do Film Tagger**.

- **Revisão** `vqc-app-00021-c8v`, imagem `...vqc-app:0ddf2017c27a3e767b5950acc1c49b08868712a9`, Cloud Build `c7170d05-538d-4f09-b23f-344ae2b5743b`. O Film Tagger passa a ler a secundária inteira (função, faixa no campo e profundidade por defensive back; lista parcial é descartada); o campinho 2D desenha cada back onde foi lido e a legenda diz o que foi lido e o que segue em desenho padrão; bloco recolhido 'Detalhes da leitura' na Fase 1 do Film Room. Testado com formato sintético baseado em resposta real do `gemini-4-hydrogen`; **leitura da secundária em vídeo real ainda não verificada**.

- **Revisão** `vqc-app-00022-8pd`, imagem `...vqc-app:157c2de78b497748c3fb24971d52a8d43887f7fb`, Cloud Build `c36f5842-ccc7-4b3e-a874-735d4f1eb0ce`. Correção do ataque no campinho após o teste da secundária: (1) diferença só de receptor colado versus separado não contesta a formação (distribuição, backfield, lado de trips e família iguais); (2) numa divergência real entre Tagger e Verifier o nome da formação do Tagger é mantido com confiança baixa, em vez de virar UNKNOWN; (3) sem nome de formação, o campo usa a contagem de receptores lida (2x2, 3x1, 1x3) antes do padrão por pessoal. Vale para rodadas novas. **Não homologado em vídeo real.**

- **Revisão** `vqc-app-00023-7bp`, imagem `...vqc-app:a959fdf64f3ee57946497e7b3b6821aa504a4e6d`, Cloud Build `ea5786b4-37a9-446c-bfec-23217e114ba7`. Espera maior no 429 do Vertex: até 4 repetições (cerca de 10, 25, 50 e 90 s, uns 3 minutos) dentro da mesma chamada reservada. Mensagem do Google nos logs: `Resource exhausted. Please try again later` (capacidade compartilhada do modelo; nenhum contador de cota excedida se mexeu). Segunda conciliação do livro-razão aplicada em 2026-11-18 (ver docs/VQC_RECONCILIATION_CASE_2026-11-17.md).

- **Revisão** `vqc-app-00024-prh`, imagem `...vqc-app:8ffbb86a1e06b7c73e53699f927a309ecebf0d9e`, Cloud Build `ad74ed2f-bc9c-43da-8b34-4e85d2651672`. **Modelo dos quatro agentes e dos três campos de modelo: `claude-sonnet-5` no Vertex, esforço médio** (antes `gemini-4-hydrogen`). Claude não lê vídeo nem gs://: o vídeo do snap não é enviado e os frames vão como imagens base64; plano canônico de **24 frames** por snap (8 pré-snap), botão 'Reextrair frames (24)' para snaps antigos. Dependência nova `@anthropic-ai/vertex-sdk`. Política `vertexBudgetPolicies/staging-claude-sonnet-5`: tetos de US$6 (entrada) e US$30 (saída) por milhão, **não verificados** (preço do Vertex não confirmado; Anthropic cobra US$2 e US$10); envelope de 300000 tokens de entrada e 20000 de saída, que o cliente aplica antes de enviar; reserva de 1.317 centavos por chamada; hash fixado `736b40512ba2d1656d6382b598cbc04f4409d23a4b4d56ad3188f6c7558238a1` (antes `7fcd3df7…` do Hydrogen). Teto mensal mantido em 150000. Reverter: reimplantar `vqc-app-00023-7bp` e voltar o hash `7fcd3df765866c33fd42807d243e9be3ee11a2e3cf412558c748c4f482d48250`. **Chamadas do Claude nunca testadas; o modelo precisa estar ativado no Model Garden (aceite de termos do usuário).**

- **Revisão** `vqc-app-00025-76n`, imagem `...vqc-app:5e0754803d49e59964f3ad4e1cad0b0fb0198d04`, Cloud Build `f4335054-4ab0-4367-bec6-b3a65a2b1050`. **Os quatro agentes voltam ao `gemini-4-hydrogen`** porque o projeto não tem cota do Claude: a primeira chamada real do `claude-sonnet-5` recebeu 429 com `Quota exceeded for aiplatform.googleapis.com/global_online_prediction_requests_per_base_model with base model: anthropic-claude-sonnet` e o Cloud Monitoring mostra limite 0 (modelo ativado, mas sem cota; pedir aumento em Cotas e limites do sistema; contas de teste podem ser recusadas). O modelo pago agora é escolhido por variável de ambiente `VQC_PAID_MODEL` (`claude-sonnet-5` por padrão no código, `gemini-4-hydrogen` no staging) junto com o hash fixado da política: hash do Hydrogen `7fcd3df7…` de volta; política do Claude `staging-claude-sonnet-5` (hash `736b4051…`) continua criada. Voltar ao Claude = `VQC_PAID_MODEL=claude-sonnet-5` e o hash `736b40512ba2d1656d6382b598cbc04f4409d23a4b4d56ad3188f6c7558238a1`, sem mudar código. Também: o shell pré-snap (1-HIGH, 2-HIGH, 0-HIGH) passa a definir quantos safeties ficam fundos no campinho quando a secundária não foi lida. O plano de 24 frames e o cliente do Claude continuam no código.
- **Revisão** `vqc-app-00026-pcp`, imagem `...vqc-app:d480009cdce69e37e774defcf880d383a4161ccc`, Cloud Build `60052568-8552-4aed-9c58-bb8a3559786c`. O gate de mídia exata (`VQC_EXACT_MEDIA_PARTS_INVALID`) foi dimensionado para o plano de 24 frames (25 arquivos, 54 partes, legendas até 16 KB). Modelo segue `gemini-4-hydrogen` (`VQC_PAID_MODEL` conferido). Build feito de `git archive` .tar.gz (um diretório com `.gcloudignore` exclui `tests/` e quebra o smoke do Dockerfile).
- **Revisão** `vqc-app-00027-l26`, imagem `...vqc-app:524f3619bfb44ec88acb269db052a75a9118b322`, Cloud Build `6694e75e-9d27-4b6d-8787-add1b2a2ae8d`. Campinho: o banner de conflito do apex nomeia o nickel quando não há SAM, e o linebacker é deslocado para o vão ao lado do linemen à frente dele (rótulos não se sobrepõem). Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00028-2g4`, imagem `...vqc-app:b3e6e9b7595c82ea8f0a272b84f536eece44a475`, Cloud Build `680af53c-c655-4086-8df8-2be36e8ac1b1`. A linha '3-Tech' do campinho mostra o lado do 3T lido (some sem leitura); o prompt do Tagger ancora o lado de cada lineman no centro e avisa para não espelhar o 3 e o 2i (a medição offline do Clip 018 mostrou o 3-tech no lado esquerdo do ataque e o campinho o desenhava à direita). Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00029-ptp`, imagem `...vqc-app:ff0b9b7f3a46185554f796c388c5e2439dc068f7`, Cloud Build `430772a3-c584-411c-a6a2-e9bf1b76eace`. Em 429 do Vertex o app agora tenta 5 vezes (15, 30, 60, 90 e 100 s, 295 s no total) antes de desistir. Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00030-h7h`, imagem `...vqc-app:d9e77e69d8a9da2b211526031e3e6937c617f1d7`, Cloud Build `61d653ae-5730-473f-85ed-8b541047f88b`. `gemini-3.8-flash` entra como terceiro modelo pago permitido (reserva do Hydrogen em 429): política `vertexBudgetPolicies/staging-gemini-3.8-flash` criada (tetos de US$4 e US$20 por milhão, **não verificados**; preço citado em pesquisa: US$0,75/US$3,75 até 31/12/2026 e US$1,50/US$7,50 depois; envelope 1.048.576 de entrada e 65.536 de saída; reserva de 3.021 centavos por chamada), hash fixado `bbbe0120dd75e99e6b53ef84cdd1bb0ed375a077652d708da11148f24bf9bb32`. **O staging continua no Hydrogen**; trocar = `VQC_PAID_MODEL=gemini-3.8-flash` e esse hash, sem código. Nunca chamado.
- **Revisão** `vqc-app-00031-d5s`, imagem `...vqc-app:3dccad2f37d6d0574549b2b4462c870b601bda9e`, Cloud Build `8d340ea6-5703-4fab-9a9a-16a90b1118b9`. Campinho: a frase do banner de conflito expande ao clicar (botão com seta e dica ao passar o mouse) e aparece também em telas pequenas. Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00032-t65`, imagem `...vqc-app:b2e763607497c7ebecf667d3366fa42aeced279b`, Cloud Build `be9e00a5-dd49-4875-90b9-b6c9220992ec`. Tema claro revisado: 490 combinações de cor medidas num navegador com 5 cores de time (130 abaixo de 4,5:1 antes, 1 marginal a 4,37:1 depois: botão rosa com texto escuro em Games.tsx). Todas as famílias (verde, laranja, rosa, vermelho, azul-céu, roxo, violeta, fúcsia, rosa, laranja, amarelo, verde-água, lima, verde) têm texto escuro e fundos 800-950 pálidos no tema claro; a cor do time vira texto escurecido (40% + preto); time vermelho e botões índigo tratados; teste de cobertura de famílias. O tema escuro não foi alterado (18 combinações abaixo de 4,5:1 já existiam). Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00033-vm9`, imagem `...vqc-app:4a4c50a6461586ad636eaf1a9a747a6679b15edb`, Cloud Build `a23f25a0-e291-411a-a028-519e6f95bb30`. Campinho: a camada Gaps desenha no campo a ocupação das oito faixas (D-L a D-R) a partir das posições desenhadas; as rotas do contra-ataque IA e do Play Designer aparecem em qualquer fase; o Play Designer cria rotas ponto a ponto (Criar rota, Enter conclui, Backspace desfaz, Esc cancela; salvas em `drawnRoutes`); camadas ligadas sem dado (cobertura UNKNOWN, sem leitura pós-snap) mostram uma faixa explicando o porquê; legenda do botão de atalhos mais legível. Tela de carregamento: o Coach Pigskin no lugar do quadrado VQC. Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00034-rjk`, imagem `...vqc-app:bf0b45347920ab2dc0039b54ba2eafb1fbbf72fc`, Cloud Build `071e06e2-b349-4460-b6a6-48da6eb8ba26`. Tela de carregamento: placar GAME CLOCK que conta de 0:05 a 0:00 enquanto o Coach Pigskin, em 0:00, faz o T de timeout (humor `timeout` novo no mascote); com movimento reduzido fica parada em 0:00 com o T levantado. Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00035-jj2`, imagem `...vqc-app:8044ad42b8f2399d066dbc9225a7a358b123d42a`, Cloud Build `272314ed-0712-44d4-a58d-0884c0defcb3`. **Claude removido** do código (cliente, dependência `@anthropic-ai/vertex-sdk`, linha de preço): Gemini 4 Hydrogen é o modelo principal (padrão do código quando `VQC_PAID_MODEL` não está definida) e Gemini 3.8 Flash a reserva (trocar = `VQC_PAID_MODEL=gemini-3.8-flash` e o hash `bbbe0120…`, sem rebuild); modelo rápido padrão `gemini-3.8-flash`, modelo de vídeo `gemini-4-hydrogen`; configurações salvas com `claude-sonnet-5` migram uma vez. A política `vertexBudgetPolicies/staging-claude-sonnet-5` continua no Firestore sem uso. Tela de carregamento: segura até a cena inteira do timeout (5,3 s) rodar uma vez por carga de página, contínua entre as telas de carregamento, sem segurar com movimento reduzido. Staging segue no Hydrogen.
- **Revisão** `vqc-app-00036-4h8`, imagem `...vqc-app:d98ef601df5df1d98c705805a814d87ebca9046e`, Cloud Build `a1ea11ec-b488-4910-9e25-8a2aa138663d`. Tela de carregamento: a espera da cena do timeout (5,3 s, uma vez por carga) agora é uma camada por cima do app, e não substitui o app; o app continua montando e carregando por baixo, então o tempo é o maior entre a cena e o carregamento real, e não a soma (a versão da revisão 00035 atrasava o pedido das equipes até o fim da cena). Modelo segue `gemini-4-hydrogen`.
- **Conciliação do ledger de 2026-11 (2026-11-19, aprovada pelo operador no chat)**: o teto interno de 150000 centavos foi atingido (`VQC_VERTEX_GLOBAL_OPERATOR_BUDGET_EXHAUSTED`) com reservado 141778 (32 chamadas sem conciliação) e liquidado 8100. As 32 chamadas foram liquidadas a 250 centavos cada (estimativa conservadora do operador, **não medida no faturamento do Google**): reservado 0, liquidado 16100, não conciliadas 0, teto mantido em 150000, lista de requisições usadas preservada. Escrita com pré-condição de `updateTime`. Cada chamada do Hydrogen reserva 4531 centavos no pior caso e não libera sozinha: o teto enche de novo em cerca de 30 chamadas; a liquidação automática por uso real segue como proposta, sem decisão.
- **Revisão** `vqc-app-00037-5pc`, imagem `...vqc-app:38f270c043897c07523d4d948fe22ba7d7caedd5`, Cloud Build `fcfdfdba-aace-4140-beca-a759b4430f07`. (1) **Terceira leitura da formação** (agente pago `FORMATION_TIEBREAK`, mesmo gate de gasto, +1 chamada só quando o Film Tagger e o verificador discordam; 2 de 3 vale, senão continua CONTESTED). (2) **Direção do ataque declarada pelo treinador** no cabeçalho do Film Room (`Ataque vai para`: Cima, Baixo, Esquerda, Direita; rota `POST /api/snaps/:id/offense-direction`, sem chamada de IA): entra nos prompts como fato e decide a conversão dos lados; posições no eixo errado viram conflito. (3) Regra das linhas de jarda nos prompts do Tagger e do verificador: no Clip 002 o Tagger rotacionou o campo em 90 graus (defesa 'à esquerda' quando está acima), o que preserva o 2x2 e troca os lados da defesa. Snaps já lidos mantêm a orientação com que foram lidos: definir a direção e rodar o Tagger uma vez em run nova. Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00038-hzv`, imagem `...vqc-app:b9eb3c3f9569883905681eb3d4be865987e5e611`, Cloud Build `c2c02646-d1bc-42e8-a93e-a6376b721511`. Uma secundária lida por completo, mas com dois rótulos NICKEL, não é mais descartada inteira: o NICKEL extra vira DB e o lado do nickel fica desconhecido (no Clip 002 isso fazia o campinho voltar ao desenho padrão dos DBs). O campo `defensiveAlignment` do snap `SNAP-CLIP-1794939981088-6jjoa` foi regravado uma vez a partir da saída já guardada do Tagger (run `RUN-4c0f0192…`), com a regra nova, sem chamada de IA e sem custo. Modelo segue `gemini-4-hydrogen`.
- **Revisão** `vqc-app-00041-dox`, imagem `...vqc-app:b1431c0b5051358fd2e19adf08f7f0caa3d17bf7`, digest `sha256:7197ce964212b45017604aec8cf1f1c7d8874156b91cdabd09276374e61e3b43`, Cloud Build `429e278e-12db-4fff-8cb4-1fa22c8d3d0b`, CI verde no mesmo SHA (5 workflows). Mescla as correções do D05 (revisão `00039-koy`, branch `codex/d05-field-qc-staging-20261123`) com o módulo de reconciliação de shell (`server/analytics/shellReconciliation.ts`, ainda não ligado a API nem interface). Nenhuma chamada de IA. Rollback: `gcloud run services update-traffic vqc-app --region=southamerica-east1 --project=analise-de-videos-vqc-staging --to-revisions=vqc-app-00039-koy=100`. Nota: `.gcloudignore` exclui `tests/`, mas o Dockerfile roda testes; o `gcloud builds submit` precisa de `--ignore-file` sem `tests/` e de `--gcs-source-staging-dir` no bucket `vqc-build-source-analise-de-videos-vqc-staging`.
- **Revisão** `vqc-app-00043-vex`, imagem `...vqc-app:5b8b60f3c00817a729778ca825692740b04c86f4`, digest `sha256:f60a62fb959993ddf1d76c45e94335a41db709ab8229dc3826f09ec06fdb726c`, Cloud Build `26515eaa-10db-4e29-b9ea-9cfebf8d6e0d`, CI verde no mesmo SHA (5 workflows). Revisão humana do shell pré-snap ligada: rota `POST /api/snaps/:id/shell-review` (sem IA, grava em `snap.shellReviews`, um registro por execução) e painel no Film Room. Tag `shellrecon` (0% tráfego padrão; tráfego público permaneceu em `vqc-app-00041-dox`).
- **Revisões** `vqc-app-00044` a `vqc-app-00049-mip` (2026-11-23 a 2026-11-24):
  - `vqc-app-00046-jut` (`96c46d5`, `gemini-4-hydrogen`, sem tag atual).
  - `vqc-app-00047-tan` (`96c46d5`, `gemini-3.8-flash`, tag `sdk3`, 0% tráfego padrão).
  - `vqc-app-00048-rir` (`5974e4b`, `gemini-3.8-flash`, sem tag atual).
  - `vqc-app-00049-mip` (`2882ecb`, digest `sha256:f6dd0bc4…`, Cloud Build `9630a915-a7ba-4e6f-9fc7-e8c82341dccc`, `gemini-3.8-flash`, tag `replay`, 0% tráfego padrão; painel de shell e importação de replay por evidências verificados em sessão autenticada).
- **Tráfego público vigente e hardening de staging (2026-11-25)**:
  - Tráfego padrão 100% mantido deliberadamente em `vqc-app-00041-dox` até build unificado com os fixes locais de FilmRoom/censo/trava temporal.
  - **Ledgers Vertex**: conciliadas as 38 reservas abertas de `2026-11` (`reservedCents: 128388 -> 0`, `settledCents: 19800 -> 23400`, `unresolvedChargeCount: 38 -> 0`; teto medido no Monitoring de +R$ 36,00, não fatura; backup local salvo), backfilled `vertexBudgetReconciliations/2026-11-19-manual-operator`, registrado `2026-11-25-manual-operator`, e provisionado `vertexBudgetLedgers/analise-de-videos-vqc-staging_2026-12` (teto `150000`) antes da virada UTC de 30/11 às 21h BRT.
  - **Governança e segurança aplicadas em `analise-de-videos-vqc-staging`**: `firestore.rules` estrito do Git reimplantado (backup do ruleset anterior salvo); proteção contra exclusão e PITR habilitados no Firestore; CORS do bucket `vqc-film-analise-de-videos-vqc-staging` ampliado para alias curto e 4 tags Cloud Run; auto-cadastro aberto desabilitado no Firebase Auth e domínios `run.app` autorizados; Secret Manager habilitado com `vqc-media-session-secret` e permissão para `vqc-runtime-sa`; política de limpeza configurada no Artifact Registry (`vqc-staging`).
