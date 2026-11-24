# D05 — relatório final do replay em coordenadas de campo

Data: 2026-11-24. Branch `codex/evidence-field-replay`, HEAD `fa41fdb` (15 commits locais desde `303f470`, nenhum publicado). D05 é DEVELOPMENT. Este relatório resume o estado; os detalhes por etapa estão em `VQC_SEEDED_TRACKING_PROGRESS.md` e `VQC_EVIDENCE_REPLAY.md`.

## 1. Veredito

O campinho agora reproduz, em coordenadas fixas de campo com origem na bola do snap, **21 dos 22 atletas até cerca de 6 s**, **os 22 confirmados por humano no quadro 240**, 20 deles no quadro 285 e 19 no 311, mais a **bola em 17 quadros marcados** (replay `013`). A verificação no Film Room real, sincronizado com o vídeo D05, cobriu o replay `010`; o `013` foi validado só pelo schema e por amostragem de tempos. **Não é uma reconstrução homologada**: a identidade fora das âncoras humanas é candidata (medida em 7–10 rastros, com 57–89% de acerto), o erro de posição dos pés é de ≈0,5–0,9 jd e depois de ≈7 s a cobertura cai para 6–10 atletas por quadro. As seções 3 e 7 descrevem o `011`; a seção final «Atualização» traz o `013`.

Níveis (definição de `AGENTS.md`):

| Nível | O que se enquadra |
| --- | --- |
| IMPLEMENTADO | Contrato `FieldReplaySchema` com `basis`/`identity` por ponto, `replayAt` com bola, tela do campinho, trava de escala, máscara de uniformes amarelos, faixa de controles do reprodutor, grupos de disputa. |
| TESTADO COM MATERIAL SINTÉTICO | Todos os itens acima, com testes positivos e negativos (Python 138 testes, 1 pulado; Node 1641 testes, 1614 aprovados, 27 pulados, 0 falhas; lint aprovado). |
| VALIDADO POR TREINADOR | 22 inicializações (preservadas); 9 atletas em 4 quadros (36 cliques) e os outros 13 em 4 quadros (240, 260, 285, 311; 48 cliques, 4 não identificados); os 9 do contato mais 3 quadros (205, 222, 298; 26 cliques e 1 não identificado); 12 pontos em linhas pintadas (quadros 285 e 295); 16 marcações da bola + 1 do snap. Cada resposta vale para o quadro marcado, não para trajetória. |
| HOMOLOGADO EM VÍDEO REAL | **Nenhum.** Verificação visual do implementador no Film Room, sem aprovação do treinador. |

## 2. O que existe (artefatos privados, fora do Git)

Raiz: `<raiz local dos experimentos, fora do repositório>`.

- `outputs\vqc-d05-field-replay-018\replay.json` — replay mais completo (312 quadros, 0–10,37 s, 5331 pontos). `meta.json` ao lado. Válido pelo `FieldReplaySchema`. Substitui `004`, `006`, `009`, `010`, `011` (C14 no 311 removido, C12 atualizado), `012` (regra mais conservadora, descartada), `013` a `016`.
- `outputs\vqc-d05-detection-assisted-040` — rastros candidatos (execução usada), com `identity-audit.json` e vídeo comparativo.
- `outputs\vqc-d05-confirmed-reseed-001`, `vqc-d05-anchor-bridges-001/002` — reinícios e pontes a partir das confirmações humanas.
- `outputs\vqc-d05-calibration-check-001/answers.json`, `vqc-d05-ball-marks-001/answers.json` — respostas do treinador.
- `work\build-d05-field-replay-10.py`, `score-d05-calibration-line-check.py` e os demais scripts diagnósticos. Não são CLI de produção; cada um escreve em uma pasta nova.

Todos os artefatos registram hashes do vídeo, do manifest, das respostas e do código executado. Para ver no Film Room é preciso importar o JSON na jogada com os mesmos `snapId`, `analysisRunId` e `evidenceVersion`; a jogada TTA (clipe D05) ainda não tem `runId`, e a auditoria que o criaria chama Vertex (não autorizado).

## 3. Cobertura do replay `010`

Atletas por quadro por segundo (mediana; mín.–máx.), pontos confirmados por humano e quadros com bola:

| Segundo | Atletas | Pontos confirmados por humano | Quadros com bola |
| ---: | --- | ---: | ---: |
| 0 | 21 (18–21) | 0 | 0 |
| 1 | 21 (19–21) | 0 | 0 |
| 2 | 21 (19–21) | 0 | 0 |
| 3 | 20 (14–20) | 0 | 0 |
| 4 | 19 (12–21) | 19 | 0 |
| 5 | 20 (9–21) | 0 | 1 |
| 6 | 17 (11–21) | 0 | 6 |
| 7 | 12 (7–16) | 0 | 3 |
| 8 | 3 (1–9) | 18 | 4 |
| 9 | 2 (1–9) | 9 | 3 |
| 10 | 3 (1–9) | 9 | 0 |

Pontos: 4551 por base de caixa, 36 por clique de torso, 43 contatos com o solo marcados por humano, 17 da bola. Identidade: 4401 candidatos rastreados a partir da inicialização, 174 candidatos entre confirmações, 72 confirmados por humano no quadro. C21 nunca foi rastreado de forma utilizável. O snap (5,8 s) tem 20 atletas.

## 4. Erros medidos

| Componente | Medida | Observação |
| --- | --- | --- |
| Calibração (quadros 285 e 295) | Ao longo do campo, erro máximo 0,28 jd (RMS ≈0,17); distância 20–30 jd medida 9,79–9,85 (esperado 10); lateral 0,5–0,7 jd incluindo erro de clique | Contra 12 pontos em linhas pintadas. Dois quadros, não certificação do trecho. |
| Pé estimado | Mediana 0,5–0,9 jd até o pé humano mais próximo (3–5 pontos por quadro, 151/174/219) | Não inclui erro de calibração. A base da caixa do detector fica ≈0,11 altura abaixo do pé (35 casos); nas caixas do rastreador o viés é ≈0 com MAD 0,13 (10 casos). |
| Estabilidade do pé | Mediana da velocidade entre quadros 0,17 jd/s; p95 7,7 jd/s; máximo 12,0 (limite da trava) | Medida de consistência, não de acerto. |
| Bola | Sem referência independente além do snap | Ponto de imagem projetado no chão, sem altura. Velocidades entre marcações: 1–2 jd/s carregada; 23–30 jd/s em 229→244 (passe, inclui paralaxe). |
| Identidade | Rastros candidatos sobre o atleta certo: 8 de 10 (quadro 240), 8 de 9 (285), 4 de 7 (311) | Contra os cliques do treinador, amostras de 7–10 rastros. Pontes entre âncoras: 11 de 27 trechos dos nove atletas e 10 de 22 trechos dos outros 13 validados nos dois sentidos. |

## 5. Decisões e correções ao longo do trabalho

Mudanças que valem: máscara de uniformes amarelos (matiz 40) e trava de escala relativa à mediana dos outros rastros; correção de detector exigindo IoU ≥ 0,2 com o fluxo contínuo (evitou troca C15/C17); descarte da faixa de controles do reprodutor; disputas persistentes reportadas como grupos, sem resolvedor; pés estimados com filtro de mediana de 5 quadros; contatos humanos como autoridade na trava de 12 jd/s.

Decisões negativas, preservadas como medição: detector COCO não enxerga a bola; suavização cúbica da calibração em 270–311 não melhora o replay e perde na consistência lateral; usar IDs locais das marcações humanas como identidade temporal é inválido (o mesmo atleta é O3 em 174 e O4 em 219).

Erros meus corrigidos no registro: diagnóstico de "degraus de calibração" nos descartes (a causa era a diferença entre pé humano e pé estimado); confusão entre pan real e ruído da calibração.

## 6. Mudanças de contrato

`FieldReplaySchema`, por ponto, campos opcionais `basis` (`GROUND_CONTACT_MANUAL`, `ESTIMATED_FEET_FROM_TORSO_CLICK`, `ESTIMATED_FEET_FROM_BOX_BOTTOM`, `BALL_IMAGE_POINT_PROJECTED_TO_GROUND_PLANE`) e `identity` (`HUMAN_CONFIRMED_AT_THIS_FRAME`, `CANDIDATE_BRIDGED_BETWEEN_HUMAN_CONFIRMATIONS`, `CANDIDATE_TRACKED_FROM_HUMAN_SEED`). Compatíveis com arquivos antigos. `replayAt` não herda `identity` em pontos interpolados e interpola a bola entre marcações esparsas na janela de 0,2 s e no mesmo segmento de câmera, inclusive em instante exato de quadro sem marca; jogadores nunca são ligados por cima de um quadro ausente. `EvidenceReplayBoard` centra a origem em x=300, limita a largura e mostra o anel de identidade confirmada. Nenhuma mudança em API, Firestore, SnapMaster, QC, Film Tagger ou persistência.

## 7. Limites que impedem a promoção

1. Identidade candidata fora das âncoras humanas; sem validação por trecho completo.
2. Pé estimado com erro de 0,5–0,9 jd; adequado para formação, não para movimento fino.
3. Depois de ≈7,5 s só há 9 atletas e a bola; 13 atletas sem continuidade pós-contato.
4. Calibração verificada em dois quadros; descontinuidades de 0,3–0,8 jd entre quadros no trecho 276–364. `camera_maps` do rastreador mistura, no quadro 311, o sistema do retângulo e o da referência alternativa (não medido).
5. Bola: sem altura, sem identidade de quem a carrega, 14 quadros sem marca, 17 marcas.
6. C14 no quadro 311: conferido pelo treinador. Só o capacete de C14 aparece, coberto por um jogador de branco; o clique anterior estava no jogador que o cobre. A posição foi marcada como não identificada e **removida** do replay: C14 termina no quadro 285 (9,5 s). C12 foi reconfirmado com novo clique (deslocamento de 0,1 jd).
7. Lado ofensivo/defensivo inferido pela cor do uniforme, não marcado.
8. Nenhuma validação em outro vídeo; D05 é um único clipe.
9. A animação não deve ser promovida a fato tático nem usada para aprovar motion, shift, Jet ou Orbit.

## 8. Próximos passos recomendados (em ordem)

1. Mais contatos humanos de pé (ou detecção de pose, com licença verificada) para reduzir o erro de 0,5–0,9 jd; é o ganho de maior efeito na qualidade.
2. Mais âncoras humanas nos quadros intermediários (por exemplo 260) para os 13 atletas da terceira rodada, onde as pontes de 45 quadros falham em 4 dos 22 trechos, e para os poucos atletas com perda longa.
3. Corrigir a mistura de sistemas no quadro 311 do rastreador e repetir as pontes que cruzam esse quadro.
4. Só então decidir sobre promoção: criar a execução da jogada no produto (com autorização para os custos), importar o replay e submeter a revisão do treinador.

## 9. Custos e restrições respeitadas

Custo externo zero. Sem Vertex/Gemini, build, deploy, push, upload do vídeo, treinamento, download de pesos ou uso de Clip 002/HOLDOUT. Leituras do Firebase de staging apenas para visualizar o Film Room, com a sessão do próprio treinador; nada foi gravado. Vídeo, quadros, respostas e rastros ficam fora do Git. A inicialização humana de 22 atletas e todas as saídas originais permanecem intactas.


## Atualização: terceira rodada de confirmação (13 atletas, quadros 240, 285 e 311)

Respostas do treinador (`VQC-D05-GROUP-IDENTITY-CONFIRMATION-03`, cópia em `outputs\vqc-d05-human-confirmation-003\answers-round3.json`): 39 respostas, 35 confirmadas e 4 «não identificado» (C01 e C13 nos quadros 285 e 311). SHA-256 e PTS conferem. Com as rodadas anteriores, todos os 22 atletas têm confirmação humana no quadro 240.

**Primeira medida independente de acerto de identidade dos rastros candidatos** (rastreador, execução `040`, contra os cliques do treinador; critério: a caixa contém o clique do atleta e de nenhum outro):

| Quadro | Rastros com caixa | Sobre o atleta certo | Sobre outra pessoa |
| ---: | ---: | ---: | --- |
| 240 | 10 | 8 | C15, C19 |
| 285 | 9 | 8 | C15 |
| 311 | 7 | 4 | C03, C17, C18 |

Leitura: o acerto cai de 80% (240) para 89% (285, amostra diferente) e 57% (311); a confirmação humana pegou rastros que seguiam a pessoa errada (C15 e C19 já no 240, e C03, C17 e C18 que se perderam entre 285 e 311). C14 também está fora do clique no 240. Amostras de 7 a 10 rastros; não é taxa geral. Rastros sem caixa no quadro (C01, C06, C21 e a maioria dos nove do contato) não permitem julgamento.

**Pontes entre as novas âncoras** (240→285 e 285→311, 22 trechos dos 13 atletas, mesmo critério e os dois sentidos): 10 chegam ao clique certo nos dois sentidos, 8 em um sentido e 4 em nenhum.

**Replay `013`:** para os 13 atletas entram as âncoras 240, 285 e 311 (pé estimado do clique de torso, `HUMAN_CONFIRMED_AT_THIS_FRAME`) e, para os atletas cujo rastro cai sobre o clique do 240 e é contíguo de 120 a 239 (C02, C03, C04, C05, C12, C13, C17, C18, C22 — C13 não é contíguo e não recebe o rótulo), os pontos 120–239 passam a `CANDIDATE_BRIDGED_BETWEEN_HUMAN_CONFIRMATIONS`, pois ficam limitados por duas confirmações humanas (inicialização e quadro 240). Os rastros comprovadamente errados no 240 (C14, C15, C19) mantêm candidatos só até o snap (quadro 174), quando os jogadores estão parados; o que não tem caixa no 240 não foi julgado e permanece candidato. Resultado: 4762 pontos; 22 atletas no 240, 20 no 285 e 19 no 311; atletas por quadro (mediana) 21 até 3 s, 19 em 4–5 s, 15 em 6 s, 10 em 7 s e 6–7 de 8 s em diante. Identidade: 106 pontos confirmados por humano, 1211 candidatos limitados por duas confirmações e 3445 candidatos rastreados a partir da inicialização. Schema válido; sem alteração de contrato nesta etapa.

Limites que mudam: a identidade deixa de ser só disponibilidade (há uma medida de acerto, pequena); ainda não há medida de erro de posição por atleta além dos 0,5–0,9 jd dos pés. C01 e C13 deixam de ter posição depois do 240 por escolha do treinador (não identificáveis). C21, antes sem rastro, tem agora três posições humanas (240, 285, 311) e nenhuma ponte validada entre elas.

## Atualização: o campinho deixa de piscar entre âncoras (replay `015`)

No Film Room real o `013` mostrava a formação quase completa nos instantes exatos de âncora (22, 20 e 19 atletas) e só 4–9 atletas entre eles, porque só se desenhava o que era confirmado ou ponte validada. O `015` (`outputs\vqc-d05-field-replay-015\replay.json`, 312 quadros, 5030 pontos, válido pelo schema) acrescenta, entre as âncoras humanas, candidatos do rastreador em duas categorias:

- **Entre duas confirmações:** a caixa do rastreador contém o clique do próprio atleta nos dois extremos (e de nenhum outro) e é contígua entre eles. Rótulo `CANDIDATE_BRIDGED_BETWEEN_HUMAN_CONFIRMATIONS`. Trechos: C02 (285–311), C04 (285–311), C05 (240–285 e 285–311), C12 (240–260), C17, C18 e C22 (240–285), C22 (285–311).
- **Continuação de um extremo:** a partir de cada âncora em que o rastro cai sobre o clique, as caixas contíguas até a âncora vizinha. Rótulo `CANDIDATE_TRACKED_FROM_HUMAN_SEED`. Exemplos: C03 (29 e 25 quadros), C19 (44), C17 e C18 (25), C02 e C12.

Efeito: mediana de atletas entre âncoras de 7 → 12 (241–259), 5 → 10 (261–284) e 7 → 10 (286–310); nas âncoras 22, 15, 20 e 19. O piscar diminui, mas não some: entre âncoras ainda há 5–14 atletas contra 15–22 nas âncoras, porque a maioria dos rastros dos nove atletas do contato não tem caixa. Cada categoria nova fica distinta na tela: `EvidenceReplayBoard` desenha confirmado com anel amarelo e opaco, ponte entre duas confirmações opaca a 80% sem anel, e candidato de um extremo claro (45%) com borda tracejada; a legenda cita os 57–89% de acerto medidos em amostras pequenas. Esses candidatos de um extremo não têm prova de identidade em todo o trecho: as medidas de 285 e 311 mostram que rastros de um extremo podem estar sobre outra pessoa. Verificado no harness local (contagens por estilo e captura); o `015` não foi reaberto no Film Room real. Lint aprovado; sem alteração de contrato; os 5 testes de replay não mudaram. Sem Vertex, build, deploy ou custo externo.

Verificação no Film Room real (jogada TTA, clipe D05, app do worktree com a configuração de staging e ajuste local temporário do `runId`, revertido): replay `015` importado sem erro. Em instantes exatos de quadro de 240 a 311: âncoras 22 (240), 15 (260; 9 confirmados e 2 claros), 20 (285) e 19 (311); nos demais quadros a mediana é 11 atletas (mín. 2, máx. 14); em instantes entre quadros (interpolados) a mediana é 9 (mín. 2, máx. 14); no máximo 3 candidatos claros por quadro; bola presente em 31 dos 72 quadros. Aos 8,5 s: 11 atletas, 9 em ponte opacos e 2 claros tracejados (C03, C19), coerentes com o estilo descrito. Resultado: o campinho ainda alterna entre ≈20 atletas nos quatro instantes de âncora e ≈11 nos demais; o piscar caiu, mas persiste. Ainda faltam âncoras intermediárias (por exemplo 260 para os 13 atletas) para reduzi-lo de forma verificada.

## Atualização: quarta rodada (quadro 260, 13 atletas) e replay `016`

Respostas do treinador (`VQC-D05-GROUP-IDENTITY-CONFIRMATION-04`, cópia em `outputs\vqc-d05-human-confirmation-004\answers-round4.json`): 13 confirmações no quadro 260, nenhuma «não identificado» (inclusive C01 e C13, que não foram marcados no 285). SHA-256 e PTS conferem. Agora os 22 atletas têm confirmação humana em 240 e 260 (os nove do contato desde a segunda rodada) e 20 e 19 em 285 e 311.

**Acerto dos rastros candidatos (execução `040`) dos 13 atletas contra os cliques**, com o quadro novo: 240: 8 de 10 com caixa; **260: 9 de 10** (C15 fora; sem caixa: C02, C06, C21); 285: 8 de 9; 311: 4 de 7. C19 estava fora no 240 e voltou a cair sobre o clique em 260 e 285; a medida é pontual por quadro, não prova continuidade. Amostras de 7–10 rastros.

**Pontes curtas (240→260 e 260→285, os dois sentidos, 13 atletas):** de 24 trechos, 18 chegam ao clique certo nos dois sentidos, 3 em um sentido e 3 em nenhum. Com trechos de 20–25 quadros o aproveitamento passa de 10 de 22 (trechos de 26–45 quadros) para 18 de 24.

**Replay `016`:** 5331 pontos, 312 quadros, válido pelo schema, sem mudança de contrato. Âncoras: 22 atletas no 240 e no 260, 20 no 285 e 19 no 311. As pontes dos trechos curtos entram como `CANDIDATE_BRIDGED_BETWEEN_HUMAN_CONFIRMATIONS` (1399 pontos contra 1324; candidatos de um extremo 3537 contra 3600). A cobertura entre âncoras quase não mudou (mediana 12, 11 e 10 atletas nos três intervalos contra 12, 10 e 10 no `015`): muitos desses atletas já tinham candidatos do rastreador entre as âncoras, e uma parte dos pontos de ponte é descartada pela trava de 12 jd/s (por exemplo 11–18 dos 19 pontos entre 240 e 259 sobrevivem por atleta). O ganho é de confiança: mais pontos passam de candidato simples para limitado por duas confirmações. O piscar entre ≈22 atletas nas âncoras e ≈11 nos demais instantes continua. Reduzi-lo mais exige mais âncoras para os nove atletas do contato (os rastros deles quase não têm caixa) ou aceitar candidatos mais fracos. Sem Vertex, build, deploy ou custo externo.

## Atualização: quinta rodada (9 atletas do contato, quadros 205, 222 e 298) e replay `017`

Respostas do treinador (`VQC-D05-GROUP-IDENTITY-CONFIRMATION-05`, cópia em `outputs\vqc-d05-human-confirmation-005\answers-round5.json`): 27 respostas, 26 confirmadas e 1 «não identificado» (C16 no quadro 222). SHA-256 e PTS conferem.

**Rastreador no contato:** nos quadros marcados, os rastros candidatos dos nove atletas que ainda têm caixa caem sobre o atleta certo em 5 de 6 casos no 205 (fora: C20) e 3 de 3 no 222; no 240 há 1 de 2 (fora: C14) e no 260 1 de 1. A partir daí quase não há caixa (7–9 dos 9 atletas sem caixa em 240–311): o rastreador abstém em vez de chutar. Amostras minúsculas.

**Pontes entre as novas âncoras** (205→222, 222→240, 285→298, 298→311; os dois sentidos): de 33 trechos, 13 chegam ao clique certo nos dois sentidos, 13 em um e 7 em nenhum. C07 e C09 ligam bem de 205 a 240; C16 liga 285→311; C11 e C12 têm trechos sem ponte.

**Replay `017`** (`outputs\vqc-d05-field-replay-018\replay.json`, 312 quadros, 5331 pontos, válido pelo schema, sem mudança de contrato). Âncoras por quadro: 19 atletas no 205, 17 no 222, 22 no 240 e 260, 20 no 285, 16 no 298 e 19 no 311. Nove atletas presentes entre os quadros 195 e 310: 415 de 1044 posições possíveis (40%), contra 332 (32%) no `016`; por quadro, a mediana de atletas entre âncoras sobe de 13 para 14 (175–239) e de 10 para 11 (286–310) e fica em 12 e 11 nos demais. Identidade: 145 pontos confirmados por humano, 1474 limitados por duas confirmações e 3517 candidatos simples. Anchors e pontes validadas passam a prevalecer sobre candidatos do rastreador no mesmo quadro e atleta.

O contato continua sendo o limite: mesmo com 27 respostas, os nove atletas ficam cobertos em 40% das posições possíveis nesse trecho, e a parte restante permanece lacuna. O piscar do campinho entre ≈20 atletas nas âncoras e ≈11 nos demais instantes persiste, só mais curto. Sem Vertex, build, deploy ou custo externo.

## Fechamento do D05 e experimento de cobertura com RF-DETR (resultado negativo)

**Fechamento.** A pedido do treinador o D05 foi fechado como está: replay  17 (5331 pontos), sem novas rodadas de cliques. Estado final verificado: branch codex/evidence-field-replay, 24 commits locais desde 303f470, nenhum publicado; lint aprovado; testes Node 1641 (1614 aprovados, 27 pulados, 0 falhas); testes Python offline 138 (1 pulado, 0 falhas); git diff --check sem avisos. Não é uma reconstrução homologada; os limites das seções 7 e das atualizações permanecem.

**Experimento de cobertura, pré-registrado antes de rodar** (work\preregistration-d05-dense-rfdetr.md, SHA-256 a227267a7e361e5f1a486cf7daa389da677b99c3ad02b08b80d7c316fcbd812). Pergunta: um detector melhor e mais denso, ligado ao rastreador sem alterá-lo, coloca mais caixas sobre os atletas confirmados sem colocar mais caixas na pessoa errada? Lista fechada: V0 (YOLOX-s, passo 6, execução  40), V1 (RF-DETR base, ladrilhos 2x, pontuação mínima 0,25, mesmos quadros) e V2 (o mesmo, a cada 3 quadros). Pesos locais (Apache-2.0, SHA-256  2ad73fd09f0c241db299eaa9ebb50c166516f18e8f2cb9730f09039172fde2d), sem download, sem Vertex, só D05. Detecções: qc-d05-detection-rfdetr-s6 ($h1) e qc-d05-detection-rfdetr-s3 ($h2). Medidas contra os cliques do treinador em 205, 222, 240, 260, 285, 298 e 311: M1 caixa sobre o clique do próprio atleta e de nenhum outro; M2 caixa existente que não satisfaz M1; M3 disponibilidade (195–310); M4 pares de IDs na mesma pessoa. Regra: adotar só se M1 ≥ V0+5, M2 ≤ V0+1 e M4 ≤ V0+5.

| Variante | M1 sobre o clique | M2 errada | M3 atleta-quadros com caixa (195–310) | M4 pares duplicados | Decisão |
| --- | ---: | ---: | ---: | ---: | --- |
| V0 (reproduz a  40, 0 diferenças) | 39 | 9 | 1363 | 0 | referência |
| V1 RF-DETR, passo 6 | 40 | 13 | 1391 | 6 | não adotada |
| V2 RF-DETR, passo 3 | 50 | 25 | 1850 | 1 | não adotada |

Leitura: mais detecções aumentam a disponibilidade (V2: +36%) e os acertos (V2: +11), mas aumentam mais ainda os erros (V2: +16 caixas na pessoa errada). O RF-DETR corrige alguns erros do YOLOX (C15 e C19 no 240, C14 no 240, C03/C17/C18 no 311) e cria outros (C20 em vários quadros, C22 e C18 no 240–285, C21, C07 em V2). Nenhum limiar, ladrilho ou constante foi ajustado depois de ver os resultados. É um único clipe, o mesmo em que o rastreador foi desenvolvido. Conclusão: o gargalo é a associação de identidade, não a detecção; mais caixas sem uma evidência melhor de identidade só trocam falta de cobertura por posições erradas. As variantes e os rastros ficam em outputs\vqc-d05-var-v0/-v1/-v2 (com sufixo -bf para o preenchimento para trás). Custo externo zero.

## Caminho 1: associação multi-quadro com âncoras humanas como restrição (pré-registrado, não adotado)

Pré-registração `work\preregistration-d05-anchor-constrained.md` (SHA-256 `c7acc74f4a73c00390ddd9157194d8be75f6ab6c32aed1f5a57be766eb96acdd`), escrita antes de implementar. Método fechado: entre duas âncoras humanas de um atleta, programação dinâmica sobre as detecções do RF-DETR a cada 3 quadros (nós em jardas com a homografia candidata, velocidade máxima 10 jd/s mais 1,5 jd, custo de distância normalizado + 0,5 de aparência (histograma HSV mascarado, a mais próxima das duas âncoras) + 0,3 por quadro-chave pulado), caminho obrigado a começar e terminar nos cliques do atleta, exclusividade por ordem de custo e abstenção quando não há caminho viável. Avaliação com uma âncora do meio retirada e só conhecida na hora de pontuar: 260 (trecho 240→285, 20 atletas), 222 (205→240, 8) e 298 (285→311, 8); 36 casos. Variante A com peso de aparência 0,5; B com 0. Regra: adotar só se SOBRE ≥ V0+8 e ERRADO ≤ V0+2.

| Método (36 atleta-quadros retidos) | Sobre o clique | Errado | Abstém |
| --- | ---: | ---: | ---: |
| V0 (rastreador `040`) | 11 | 1 | 24 |
| V2 (rastreador com RF-DETR a cada 3 quadros) | 17 | 7 | 12 |
| **A** (restrição por âncoras, aparência 0,5) | **22** | **10** | 4 |
| B (restrição por âncoras, sem aparência) | 16 | 15 | 5 |

Veredito mecânico: A e B **não adotados** (A atende ao critério de acertos, 22 ≥ 19, mas erra 10 contra o limite de 3). Leituras, sem ajuste de parâmetros: (1) a aparência ajuda de forma clara (A 22/10 contra B 16/15); (2) A responde em 32 dos 36 casos contra 12 do V0, e acerta 69% do que responde (22/32), contra 92% do V0 (11/12) e 71% do V2 (17/24); (3) frente ao V2, A tem mais acertos (22 contra 17) e mais erros (10 contra 7), portanto a restrição por âncoras ajuda mais em cobertura do que em precisão; (4) os erros se concentram em C20, C11 e C08, os atletas amassados no contato, e em C03, C12, C16 e C21. Ressalva: o quadro retido fica até 2 quadros do quadro-chave mais próximo e o critério é caixa contendo o clique, o que penaliza A e B frente às bases, avaliadas no quadro exato; é uma amostra de um só clipe e de 36 casos. Resultados em `outputs\vqc-d05-anchor-constrained-results.json`. Custo externo zero.

Próxima pré-registração possível (não executada): regra de abstenção fixada a priori pela margem entre o melhor e o segundo melhor caminho de cada atleta, avaliada em retenções ainda não usadas (quadro 285 com o trecho 260→311, e 240 com 205→260 para os nove), para trocar parte da cobertura por precisão sem ajustar nada nos 36 casos já vistos.

## Caminho 1, segunda etapa: abstenção por margem de custo (pré-registrada, não adotada)

Pré-registração v2 (`work\preregistration-d05-anchor-constrained-v2.md`, SHA-256 `19b02e489756927e39b522fc993eae33fb91b8a220c49ddd3b347bb34ae2ced7`), escrita antes de implementar e sem usar os 36 casos já gastos. Método: a variante A do teste anterior mais uma regra de abstenção: o atleta só responde se a margem (custo do melhor caminho que evita o nó escolhido menos o custo do melhor caminho) for ≥ tau, com tau em {0,3; 0,6} fechado. Retenções novas, nunca vistas: quadro 285 com o trecho 260→311 (19 atletas) e quadro 240 com o trecho 205→260 (9 atletas do contato); 28 casos. Regra: adotar um tau só se SOBRE ≥ V0+6 e precisão ≥ 0,85.

| 28 casos novos | Sobre o clique | Errado | Abstém | Precisão |
| --- | ---: | ---: | ---: | ---: |
| V0 (rastreador `040`) | 9 | 2 | 17 | 82% |
| V2 (rastreador com RF-DETR) | 11 | 7 | 10 | 61% |
| Associação por âncoras, sem regra de abstenção (referência) | 14 | 6 | 8 | 70% |
| tau = 0,3 | 1 | 1 | 26 | 50% |
| tau = 0,6 | 1 | 0 | 27 | 100% |

Veredito mecânico: nenhum tau foi adotado. A margem não separa acerto de erro: as margens dos casos certos ficam em 0,00–0,15 (um caso infinito) e as dos errados em 0,00–0,34. A causa provável é que o segundo melhor caminho costuma diferir só por uma detecção duplicada ou vizinha da mesma pessoa, de modo que a margem mede duplicação de caixas e não ambiguidade de identidade; com isso o tau abstém quase tudo. Sem ajuste de constantes. Dado de apoio: a referência sem regra reproduz a precisão do teste anterior (70% aqui contra 69% antes), com 14 acertos em 28 contra 9 do V0, o que sugere que ≈70% de precisão com cobertura alta é o patamar desse método neste clipe.

Retenções esgotadas: com os cliques atuais, não resta âncora intermediária ainda não vista (205, 222, 240, 260, 285 e 298 já foram retidas em algum teste). Qualquer nova variante (por exemplo uma margem que proíba também as detecções sobrepostas ao nó escolhido) exigiria novas pré-registração e novas marcações do treinador em quadros não usados. Resultados em `outputs\vqc-d05-anchor-constrained-v2-results.json`. Custo externo zero.

## Promoção ao staging (2026-11-24, executada)

- **PR:** [#157](https://github.com/hygorlessa/vqc-football-analytics/pull/157), empilhado sobre #156 (`codex/field-census-wiring`), Auto-fix ligado, sem merge. CI do SHA `5974e4b28d3caebab4938e72469ba8c80d96ea03`: `verify` com sucesso (1 de 1 check).
- **Build (só imagem):** Cloud Build `8e143c0d-5064-42c6-b7c9-67fca3ef8284`, `cloudbuild.staging.build-only.yaml`, fonte `git archive` do SHA acima (SHA-256 do arquivo `af05fc3b82290d97cf47d0ebbe1e1b7133d6ccb3b19e67bff6cd241b0aab71bd`), duração 5 min 3 s, SUCCESS. Imagem `us-central1-docker.pkg.dev/analise-de-videos-vqc-staging/vqc-staging/vqc-app:5974e4b28d3caebab4938e72469ba8c80d96ea03`, digest `sha256:9f274d4b78c358a8e0a7f4f1adbd7d7b0eadd66cde90681001fd966807c7dbbb`.
- **Deploy:** revisão `vqc-app-00048-rir` com `--no-traffic` e a tag `replay` (`https://replay---vqc-app-kiq6bc3guq-rj.a.run.app`), região `southamerica-east1`. O tráfego (100%) permanece na `vqc-app-00041-dox`; as tags `d05review`, `shellrecon` e `sdk3` não mudaram. Verificado sem login: `/api/health` responde `OK`, `/api/games` responde 401 sem token, e o bundle servido contém a legenda nova do campinho, `CANDIDATE_TRACKED_FROM_HUMAN_SEED` e `BALL_IMAGE_POINT_PROJECTED_TO_GROUND_PLANE`. Não verificado nesse serviço publicado: login e importação do replay. Rollback: remover a tag (`gcloud run services update-traffic vqc-app --region=southamerica-east1 --project=analise-de-videos-vqc-staging --remove-tags=replay`); a revisão não recebe tráfego.
- **Vertex:** o serviço de staging já tinha a admissão paga autorizada com teto mensal rígido de 150000 centavos e política fixada (`VQC_VERTEX_PINNED_POLICY_SHA256=bbbe0120…bb32`); esses controles não foram alterados. Uma auditoria completa de 4 agentes foi executada para a jogada TTA (D05) pelo Film Room, com a revisão `sdk3` como backend; concluída em ≈1,5 min: Film Tagger 4 observações, Tático 1, Validador de QC 1, resultado «Contestada, peso 0». Custo não lido aqui (a leitura do ledger não foi feita nesta etapa). `analysisRunId` da jogada: `RUN-d09d02f3-277f-4737-ba67-77eb56d844c8`, `evidenceVersion` 2, `snapId` `SNAP-CLIP-1795536823009-2xl3n`.
- **Replay vinculado:** o replay `017` com esses três identificadores foi importado no Film Room com o código do PR e **sem** ajuste local: aos 8,0 s, 22 atletas confirmados e a bola; aos 5,8 s, 20 atletas (13 candidatos claros) e a bola; aos 9,5 s e 10,37 s, 20 e 19 atletas confirmados. A resposta da IA nessa jogada não foi revisada e não entra no replay.
- **Estado:** nenhuma promoção de tráfego, nenhuma revisão do treinador do replay e nenhuma homologação. O replay continua sendo candidato, importado localmente.

## Revisão do treinador no serviço publicado: dois defeitos achados e corrigidos (2026-11-24)

Ao importar o replay na revisão `replay`, o treinador mandou uma captura com poucos atletas aos «8,000 s». A investigação encontrou duas causas, ambas minhas:

1. **Componente (`shared/fieldReplay.ts`).** O `replayAt` só mostrava os pontos do quadro quando o relógio do vídeo estava a menos de 1 µs do instante do quadro; em reprodução real isso quase nunca ocorre e o campinho caía no modo interpolado (só pontes validadas, 4 a 9 atletas). Correção (commit `2882ecb`): a 1/60 s (meio quadro a 30 fps) de um quadro do replay, mostram-se as observações desse quadro; interpola-se só entre quadros. Teste novo; Node 1642 testes (1615 aprovados, 27 pulados, 0 falhas); lint aprovado. CI do SHA exato `2882ecb248d9605a006a18afd5532f3c06ddbd80` verde antes do build.
2. **Dados do replay (construtor privado, sem mudança de contrato).** A trava de 12 jd/s comparava o pé de um ponto marcado pelo humano com o dos vizinhos como se ambos fossem exatos; a diferença típica (0,5–0,9 jd) excede os 0,4 jd que 12 jd/s permite por quadro, e os vizinhos de cada âncora eram descartados (quadros 241, 259, 261… com 4 atletas; o 239 com 0). Passou a valer um orçamento de erro de 0,9 jd quando um dos dois pontos é marcado pelo humano. Replay `018` (`outputs\vqc-d05-field-replay-018\replay.json`): 5331 pontos, 312 quadros, válido pelo schema; nos quadros vizinhos de 240, 260 e 285 passou de 0–4 para 9–18 atletas, e entre 240 e 311 a mediana por quadro é 12 (mínimo 6, máximo 22). O salto de posição entre uma âncora e o vizinho pode chegar a ≈0,9 jd, coerente com o erro de pé declarado; não é movimento real. Substitui o `017`.

**Build e revisão desta correção:** Cloud Build `9630a915-a7ba-4e6f-9fc7-e8c82341dccc` (5 min 4 s, SUCCESS), imagem `…/vqc-staging/vqc-app:2882ecb248d9605a006a18afd5532f3c06ddbd80`, digest `sha256:f6dd0bc477487e8e1df4d40bcbf3d67b1040a0963b3ecdf7aa17ebee7ba02f16`; revisão `vqc-app-00049-mip` com `--no-traffic` e a tag `replay` (a `00048-rir` perdeu a tag); o tráfego (100%) continua na `00041-dox`. `/api/health` responde `OK` e o bundle contém o teste de meio quadro. Verificado na sessão do treinador com o `runId` `RUN-69891653-82af-46e7-ab39-a92ea64a36f8`: em 8,000, 8,004, 7,996 e 8,012 s, 22 atletas; em 9,504 s, 20; em 10,36 s, 19; varredura de 11 quadros em torno do 240 e de 9 em torno do 260 sem quedas abaixo de 9 atletas. A `runId` da jogada mudou uma vez por uma segunda auditoria (feita pelo treinador); o arquivo do replay deve ser regenerado se a auditoria for repetida. Sem promoção de tráfego e sem homologação.
