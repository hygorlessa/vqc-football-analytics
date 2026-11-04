# Marcação automática só com vídeo — pesquisa de fontes públicas

Data: 2026-11-04. Escopo: o que dá para obter **sem chips**, apenas de vídeo, para preencher automaticamente o campo tático do VQC. Nada aqui foi executado em vídeo real além do que já consta em `scripts/offline_*`. Nível de maturidade de tudo abaixo: **pesquisa / ideia**, não implementado.

## 1. O que cada fonte realmente diz

| Fonte | O que afirma | O que NÃO oferece |
|---|---|---|
| [NFL Operations — Next Gen Stats](https://operations.nfl.com/gameday/technology/nfl-next-gen-stats/) | 20–30 receptores UWB por estádio; 2–3 tags RFID nas ombreiras, em árbitros, balizas, correntes e bola; 10 amostras/s; ~250 dispositivos por jogo. A página não menciona câmeras. | Nenhum método de vídeo. É dado de sensor, **não reproduzível** a partir de filme. |
| SlashGear (artigo citado por você) | Não localizei o artigo. Matérias equivalentes (Zebra, 2016–2018) descrevem o mesmo sistema RFID. | — |
| [SkillCorner (Medium, blog)](https://medium.com/skillcorner/a-new-world-of-performance-insight-from-video-tracking-technology-f0d7c0deb767) e [open data](https://www.github.com/SkillCorner/opendata) | Pipeline: detecção por deep learning → calibração automática dinâmica da câmera (acompanha o pan) → mapeamento para o campo. Identidade de jogadores sem treino prévio na partida (~95–97%). Só gera dado com a câmera principal ao vivo; a transmissão mostra em média 14 de 22 jogadores por quadro; posições fora de tela são extrapoladas (`is_detected`). 10 fps. | Arquiteturas, algoritmo de calibração, métricas. Dados abertos são de **futebol (A-League)**, não de futebol americano. |
| [Sloan: Ajmeri & Shah](https://www.sloansportsconference.com/research-papers/using-computer-vision-and-machine-learning-to-automatically-classify-nfl-game-film-and-develop-a-player-tracking-system) (pôster, ~2018) | Fluxo em 3 etapas sobre All-22: formação ofensiva no início → rastreio do início ao fim da jogada → rotas e velocidades. Baseado em densidade de pixels e raciocínio espacial ponderado. | Sem modelos nomeados, sem acurácia, sem limitações na página. O artigo completo não foi lido. |

Conclusão honesta: **ninguém publica a receita pronta.** O que existe é a arquitetura geral (detectar → calibrar → mapear → rastrear → identificar), e cada etapa tem método público equivalente.

## 2. Métodos públicos para cada etapa

1. **Registro do campo (calibração automática).** Nie et al., WACV 2021 ("A Robust and Efficient Framework for Sports-Field Registration"): grade uniforme de keypoints + mapas densos de distância às linhas, pensado justamente para campos repetitivos como o de futebol americano; patentes de registro por vídeo citam hash marks, sidelines e linhas de jarda. Não consegui ler o PDF (403); o resumo veio de busca. Isso substitui os 4 cliques.
2. **Detecção de pessoas.** Já avaliada offline com YOLOX-S: 12/22 em um quadro DEV. Ajuste fino com dados de futebol americano melhora (arXiv:2511.09455, dataset de MOT em futebol americano, CC BY-NC-SA — **verificar licença do dataset antes de qualquer uso**).
3. **Rastreio ao longo do tempo.** Associação por IoU/movimento + re-identificação por aparência (mesmo artigo). Câmera em movimento exige atualizar a homografia quadro a quadro (é o que a SkillCorner descreve).
4. **Time (ataque/defesa).** Agrupamento por cor de uniforme dentro das caixas: método clássico, barato, viável sem treino.
5. **Identidade.** Leitura de número de camisa só com resolução suficiente; SkillCorner declara ~95%, mas com dados proprietários. No VQC: sempre "proposta", nunca identidade confirmada.

## 3. Limites que o próprio campo reconhece

- A transmissão não mostra os 22 (média 14 na SkillCorner). Qualquer preenchimento automático precisa marcar o que foi **detectado** vs **inferido/ausente**, como o campo `is_detected` deles.
- Cortes, zoom e replay quebram a calibração; precisam ser detectados e interrompem o rastreio.
- Movimento aparente por câmera: só vale depois da homografia por quadro, e continua sendo hipótese (AGENTS.md: motion/shift exigem revisão humana).

## 4. Plano proposto (cada passo = PR pequeno, só proposta, nada persistido sozinho)

| # | Passo | Entrega | Ligação com o que existe |
|---|---|---|---|
| A | Calibração automática: detectar linhas de jarda/sidelines e **propor** os 4 pontos | Script offline + teste sintético; painel mostra "proposta" que o treinador confirma | Usa `shared/fieldCalibration.ts` |
| B | Pré-preenchimento: detector + classificação por cor propõem marcadores O/D no painel | Treinador confirma/corrige e salva (já existe o fluxo de salvar) | `CoachFieldLayoutPanel`, `scripts/offline_person_detector_yolox.py` |
| C | Rastreio com homografia por quadro | Trilhas rotuladas como hipótese; revisão humana para motion | Exige A estável |
| D | Número de camisa | Só se a resolução permitir; avaliação em clipes DEV | — |

**Status do passo A (2026-11-04):** IMPLEMENTADO e TESTADO COM MATERIAL SINTÉTICO (`scripts/offline_field_calibration_proposal.py`, 5 testes). Método clássico (máscara de linhas branca + Hough + RANSAC nas pontas das linhas de jarda), sem pesos. Em 1 quadro real de DESENVOLVIMENTO os 4 pontos marcados pelo treinador ficaram a no máximo 0,6% do tamanho da imagem do cruzamento proposto mais próximo. **Isso não é validação**: as constantes foram ajustadas olhando esse mesmo quadro, então ele deixou de ser avaliação independente. Só vale para vista alta com linhas de jarda quase horizontais; vistas laterais/de transmissão retornam `ok=false`. A sugestão de espaçamento em jardas é só sugestão (o treinador confirma). **Ligado ao painel (apenas ambiente local de desenvolvimento):** o botão "Propor calibração (automático)" chama `POST /api/snaps/:id/field-layout/calibration-proposal`, que só existe em modo de armazenamento local, fora de produção, com `VQC_PROPOSAL_PYTHON` apontando para um Python local com OpenCV (ex.: `%USERPROFILE%\vqc-detector-env\Scripts\python.exe`). A saída é validada por Zod (falha fechada), nada é gravado, os pontos aparecem como "PONTOS PROPOSTOS — NÃO CONFIRMADOS" e o botão Salvar só libera depois que o treinador confirma ou move um ponto. O espaçamento sugerido nunca é preenchido sozinho. Em produção a rota responde 501.

**Status do passo B (2026-11-04):** IMPLEMENTADO e TESTADO COM MATERIAL SINTÉTICO, só em ambiente local. `scripts/offline_player_proposals.py` roda o YOLOX-S (config `tiles`, a mesma pré-registrada) e separa as caixas em dois grupos por cor do tronco (2-means em Lab, grupo 0 = mais claro; caixa sem pixels não-grama suficientes fica `-1`, nunca é empurrada para um lado). Rota `POST /api/snaps/:id/field-layout/player-proposal` (exige `VQC_PROPOSAL_PYTHON`, `VQC_PERSON_MODEL` e `VQC_PERSON_MODEL_SHA256`; 501 em produção). No painel o treinador escolhe qual grupo é o ataque, só entram pés dentro do quadrilátero calibrado (máx. 11 por lado, ids da esquerda para a direita), os marcadores aparecem tracejados e o Salvar só libera após "Confirmar jogadores". As cores dizem "parecem iguais", não "ataque/defesa" nem identidade; árbitros e técnicos dentro do campo continuam entrando e o treinador os remove. Em 1 quadro de DESENVOLVIMENTO: 66 caixas, 2 grupos (36 claros, 30 escuros), 21 marcadores dentro do campo; **sem medição de acerto** contra as marcações do treinador nesse fluxo.

**Como medir em várias jogadas (DESENVOLVIMENTO apenas):** o treinador marca cada jogada **à mão** (calibração e jogadores, sem usar os botões automáticos, senão a medição é circular). Depois, com o emulador no ar: `node scripts/offline_export_coach_layouts.mjs --out <pasta>` (recusa rodar sem `FIRESTORE_EMULATOR_HOST`, só lê) e `python scripts/offline_evaluate_coach_layouts.py --layouts-dir <pasta> --model <yolox_s.onnx> --expected-model-sha256 <sha> --out <relatorio.json>`. O relatório traz, por jogada e agregado: erro da calibração proposta, recall e erro mediano dos jogadores (tolerância fixa de 2 jardas), e a pureza da separação por cor (concordância com o melhor mapeamento grupo→lado). Não reporta precisão. É estimativa, não validação; clipes de HOLDOUT jamais entram.

**Primeira medição em 3 jogadas (2026-11-04, DESENVOLVIMENTO, marcadas à mão pelo treinador; estimativa, não validação):** jogadores 54/66 recuperados (82%, tolerância 2 jardas; por jogada 18/22, 21/22, 15/22; erro mediano 0,3 a 0,6 jarda); pureza da separação por cor 100% nas 3 (entre os jogadores acertados); calibração automática: 1 de 3 certa (erro < 1% da imagem), 1 recusada ("sidelines_not_ordered_left_right"), 1 **proposta errada sem aviso** (um quadrilátero estreito sobre a lateral esquerda). Correção posterior: recusa `field_too_narrow_in_view` quando as duas laterais ficam a menos de 40% da largura da imagem (vista suportada = campo ocupa a maior parte do quadro). Com isso a jogada com proposta errada passou a ser recusada; **ela deixou de ser teste independente** (o resultado foi visto antes do ajuste). Dois dos três ids de jogada não foram cadastrados por mim; a origem (clipe de desenvolvimento) é presumida e deve ser confirmada. A sugestão de espaçamento não é comparável com a do treinador (primeira/última linha detectada vs. par de linhas escolhido) e saiu do relatório.

Medição: cada passo é avaliado contra marcações do treinador em clipes **DEVELOPMENT** (nunca HOLDOUT), com recall e erro em jardas, sem reportar precisão onde há pessoas fora do campo. Hoje temos 1 quadro; é preciso marcar mais jogadas, com câmeras e uniformes variados, antes de afirmar qualquer qualidade.

## 5. Fora de escopo / não faremos

- Engenharia reversa da plataforma SkillCorner (proprietária). Usamos só o que eles e a literatura publicam.
- Baixar pesos ou datasets automaticamente; qualquer ajuste fino depende de checagem de licença e de dados rotulados por treinador.
