# Reprodução temporal por evidências — protótipo local

Branch codex/evidence-field-replay, dependente de codex/field-census-wiring (#156) e da reconciliação (#155).

Implementado: contrato FieldReplaySchema e sampler binário replayAt, prévia importável localmente no Film Room ligada a videoCurrentTime. Identificação por snap/run/evidenceVersion impede importar sequência de outra execução. A referência é fixa na bola do snap; cada quadro declara hash, segmento de câmera e calibração. Não há reancoragem na bola em movimento. Mudanças de segmento, oclusão, saída da sequência e intervalos acima de 0,2 s interrompem interpolação. Interpolação linear é apenas uma aproximação visual entre observações próximas, não evidência nova.

O importador valida a estrutura, não certifica hashes contra o vídeo nem verifica geometricamente a calibração declarada. O rótulo HUMAN_REVIEWED no arquivo é uma declaração do produtor. Este protótipo não deve ser promovido como reconstrução certificada. Não há persistência, upload nem classificação automática de motion. A prévia não calcula trajetórias a partir de texto livre.

D05 DEVELOPMENT: referência local vqc-d05-revisao-validada-002 tem observações em 5.033333, 5.8 e 7.3 s, 22 marcadores por quadro. Identidade UNCONFIRMED e IDs locais não estabelecem correspondência temporal. Não converter esses marcadores diretamente em rastros contínuos. O intervalo entre amostras excede a janela de interpolação.

Para completar D05: extrair sequência densa com PTS e hashes do vídeo autorizado; marcar ground-contact dos atletas (não projetar TORSO_CENTER como pés); estimar calibração por quadro no mesmo sistema de referências físicas, revisando pan/zoom e segmentando cortes; associar tracklets e revisar trocas de identidade/oclusões; converter para coordenadas fixas do campo; medir erro contra marcações independentes e renderizar lado a lado com vídeo. A bola exige trilha própria e nunca desloca a origem após o snap. Detecção/rastreamento locais existentes são candidatos offline, sem promoção automática a fato tático. Não usar os contratos GOLD de benchmark como autorização de publicação.

Validação inicial sintética: três testes de amostragem, interpolação limitada, oclusões, cortes, lacunas e rejeição de tempos/IDs inválidos; lint aprovado. Nenhuma validação real da animação completa ocorreu. Sem chamadas Vertex, build ou deploy.

## Rejeição humana de rastros e gate diagnóstico

A revisão do D05 relatou falhas posteriores de continuidade de C03/C12 (caixas estacionárias apesar do movimento dos atletas) e expansão/fusão a partir do quadro195. O treinador confirmou que toda a inicialização dos22 jogadores estava correta. A exclusão global aplicada inicialmente foi ampla demais e foi supersedida: preservar a inicialização e todos os dados brutos, localizar e corrigir apenas os segmentos problemáticos. O início preciso da falha de C03/C12 ainda não foi marcado. O retorno técnico do ROI sozinho não prova continuidade de identidade. A marcação de contato no solo para C04 no quadro189 não confirma identidade e não reinicializa automaticamente um rastro.

`shared/trackingQuality.ts` avalia propostas contra detecções independentes do mesmo quadro: rejeição humana explícita de um quadro prevalece somente nesse quadro; caixas que contêm várias pessoas e rastros disputando a mesma detecção ficam ambíguos, com geometria nula. Sem apoio não há posição utilizável. O consumidor offline distingue ausência de detecções para um quadro (`NOT_EVALUATED`) de uma avaliação sem apoio (`UNSUPPORTED`). Os resultados privados ficam fora do Git.

Uma única pessoa detectada só permite `SUPPORTED_CANDIDATE`, nunca aprovação de identidade ou animação. O gate está ligado ao diagnóstico offline; não implementa recuperação de jogadores nem certificação do importador de replay. O rastreador óptico existente ainda não sustenta a jogada completa. A expansão de caixas após repetidos envelopes alinhados aos eixos foi investigada com uma variante local; corrigir esse efeito geométrico não resolve a captura de textura do gramado nem fusões de atletas. Esses casos exigem detecção independente e revisão da associação/reinicialização.

A visualização atual preserva todas as caixas disponíveis e mostra os diagnósticos por quadro. Falta de detecção independente é NAO AVALIADO, sem ocultação automática. Caixa inicial correta e observação posterior defeituosa são registros distintos; um não apaga o outro. Os segmentos suspeitos não recebem aprovação automática para animação.

## Primeira conversão real para coordenadas de campo (D05, quadros 240–311)

Arquivo privado `vqc-d05-field-replay-004/replay.json` (fora do Git; código de construção em `work/build-d05-field-replay-4.py`). Contém os nove atletas confirmados pelo treinador em 69 quadros (PTS8,0–10,37 s), 203 pontos, `source=TRACKER_CANDIDATE`, `snapId=D05-DEVELOPMENT-SNAP-174`, `analysisRunId=d05-confirmed-anchor-bridges-001`, `evidenceVersion=1`. O arquivo é válido pelo `FieldReplaySchema`.

Método. Cada quadro usa a homografia do mesmo sistema de referência do quadro174 do snap (retângulo20–30 jd): corners revisados pelo treinador quando existem (270, 311) e, nos demais, a calibração candidata propagada a partir do quadro219 (`CANDIDATE_NEEDS_REVIEW`; erro absoluto em jardas não certificado). A origem é o ponto de solo da bola do snap, projetado com os corners humanos do quadro174; não se desloca com a bola. Pontos: as quatro âncoras humanas (240, 260, 285, 311) de cada atleta, com pé estimado a partir do clique de torso (`ESTIMATED_FEET_FROM_TORSO_CLICK`), e caixas dos trechos validados nos dois sentidos (`ESTIMATED_FEET_FROM_BOX_BOTTOM`, base da caixa menos0,11 altura). Medição independente do pé: com detecções e contatos com o solo humanos dos quadros151, 174 e219 (35 correspondências), a base da caixa fica ≈0,11 altura abaixo do pé humano (MAD0,06; p90 0,2 altura); do clique de torso ao pé acrescenta-se ≈0,1 altura. Torso ou centro da caixa nunca são tratados como pé observado. O lado (ofensivo/defensivo) é inferido pela cor do uniforme dentro da caixa humana do quadro120 (nenhum defensor tem pixel amarelo); não é marcação humana.

Controles. Os pontos vindos de fluxo oscilavam até1–2 jd entre quadros consecutivos (velocidades implícitas de30–50 jd/s). Nada foi suavizado: pontos de ponte com velocidade implícita acima de12 jd/s em relação ao vizinho mantido foram descartados (64 pontos), e, em conflito com uma âncora humana, a âncora prevalece. Velocidade máxima restante por atleta ≤12,0 jd/s (limite generoso, não prova de acerto). Verificação de coerência não independente: no quadro311, C12/C14 saem em u≈−19 jd (a linha lateral, a ≈19,6 jd da bola) e d≈+8 jd (≈linha de30 jd), onde estão na imagem.

Contrato. `FieldReplaySchema` ganhou, por ponto, `basis` e `identity` (ambos opcionais, valores fechados), compatíveis com arquivos anteriores. `replayAt` não herda `identity` em pontos interpolados: confirmação humana em um quadro não vale para o instante interpolado. O campinho (`EvidenceReplayBoard`) passou a centrar a bola em x=300 (antes posições à esquerda saíam do enquadramento), mostra anel amarelo nas posições com identidade confirmada naquele quadro e uma legenda de que os pés são estimados. Testes: 4 de replay (um novo) e a suíte Node completa, 1640 testes, 1613 aprovados, 27 pulados, 0 falhas; lint aprovado. A tela do campinho não foi aberta no app nesta etapa.

Limites. Só nove dos22 atletas; sem bola; só 240–311; depois de311 a referência de campo é outra e o fluxo é fraco, portanto não convertido. Em C14 o clique do quadro311 parece cair sobre um jogador branco dentro de um emaranhado (os cliques de 240–285 estão em atleta amarelo); isso fica sinalizado para o treinador e não foi alterado. Observação sobre a base do rastreador: `camera_maps` mistura, no quadro311, o sistema do retângulo e o da referência alternativa; é possível que afete pontes e recuperações que cruzem esse quadro (não medido). Não é uma reconstrução homologada. Sem Vertex, build, deploy ou custo externo.

## Extensão para o pré-snap e o snap (D05, quadros 0–311)

Arquivo privado `vqc-d05-field-replay-006/replay.json` (fora do Git; `work/build-d05-field-replay-6.py`): 309 quadros (0–10,37 s), 4595 pontos, válido pelo `FieldReplaySchema`. Substitui o `004` como candidato mais completo; o `004` permanece preservado.

Origem dos pontos. Quadros 0–239, todos os atletas com caixa nos candidatos do rastreador (execução `040`). Quadro120: caixa da sua inicialização, `HUMAN_CONFIRMED_AT_THIS_FRAME`. Posições ancoradas em contato com o solo marcado por humano (151, 174, 219 e quadros vizinhos associados): `GROUND_CONTACT_MANUAL`, mas a associação ao ID do rastro continua não verificada. Demais: pé estimado da base da caixa. Identidade de todos os pontos fora do quadro120 e dos quadros de confirmação: `CANDIDATE_TRACKED_FROM_HUMAN_SEED` (valor novo do contrato, com teste) ou `CANDIDATE_BRIDGED_BETWEEN_HUMAN_CONFIRMATIONS`. Quadros ≥240: só os nove atletas confirmados, como no `004`. As pontes pré-contato→240 validadas nos dois sentidos (C09; C12 com lacuna de um quadro) foram acrescentadas.

Controles. Antes da trava de velocidade: nenhum contact conflict entrou; 150 pontos foram descartados por tamanho de caixa fora de 0,5–1,8× a mediana do quadro; nos quadros com marcação humana (151, 174, 219) nenhum ponto de caixa ficou a mais de 1,5 jd de um pé humano. A trava de 12 jd/s descartou 318 pontos (nunca suavizou), concentrados em quadros específicos (175, 180, 152, 151, 156, 220, 126, 219…), o que aponta para degraus entre homografias consecutivas e não para movimento real: a calibração candidata propagada tem descontinuidades acima de ≈0,4 jd entre quadros. Consequência: o número de atletas por quadro cai nesses instantes (por exemplo 11 em 151 e 7 em 219), e a prévia mostra lacunas em vez de pontos suspeitos. C21 nunca foi rastreado de forma utilizável e não aparece.

Medição (independente da identidade, não da calibração): nos quadros com marcação humana de pé, os pontos baseados em caixa (10 no total) ficam em mediana 0,5–0,7 jd e no máximo 0,9 jd do pé humano mais próximo, projetado com a mesma homografia; portanto não inclui o erro da calibração. Amostra pequena. Coerência no snap (5,8 s, 19 atletas): ataque em d de −4,9 a −0,7 jd (atrás da linha) e defesa em d de 1,4 a 11 jd (à frente).

Limites. Sem bola; calibração candidata não revisada em grande parte do trecho; descontinuidades de calibração; C21 ausente; identidade candidata fora das âncoras humanas; pós-contato só para nove atletas. Não é reconstrução homologada. Sem Vertex, build, deploy ou custo externo.

### Correção do diagnóstico dos descartes por velocidade

A seção anterior atribuiu os descartes concentrados (quadros 151, 152, 156, 175, 180, 219–222…) a degraus de calibração. A medição posterior não confirma isso. Com cinco pontos fixos da imagem projetados pela calibração candidata em quadros consecutivos, o deslocamento mediano é 0,03 jd por quadro, e não há degrau relevante antes do quadro276; os quadros revisados (0, 90, 151, 174, 195, 270, 311) coincidem com a candidata (deslocamento 0,00–0,04 jd). Os descartes agrupados em 151/174/219 vêm de outra causa: nesses quadros o pé é o contato com o solo marcado por humano, e nos vizinhos o pé é estimado da base da caixa; a diferença medida entre as duas fontes (mediana 0,5–0,7 jd, máximo 0,9 jd) excede os ≈0,4 jd por quadro que a trava de 12 jd/s tolera. Portanto o ruído limitante no pré-snap é a estimativa de pé a partir de caixas, não a calibração.

A calibração candidata tem, de fato, saltos de 0,3–0,8 jd entre quadros consecutivos a partir do quadro276 até ≈364 (mediana 0,03 jd no restante). Isso afeta o trecho 276–311 do replay e todo uso posterior. Nada foi corrigido nesta etapa. Sem build, push, Vertex ou custo externo.

## Checagem humana da calibração nos quadros 285 e 295

O treinador marcou pontos sobre linhas pintadas (duas por linha: 20 jd, 30 jd e lateral superior) nos quadros 285 e 295, entre os quadros revisados 270 e 311: 12 respostas, todas confirmadas (`VQC-D05-CALIBRATION-LINE-CHECK-01`, cópia privada em `vqc-d05-calibration-check-001/answers.json`, script `work/score-d05-calibration-line-check.py`). As marcações são pontos em linhas, não os cantos do retângulo, e têm incerteza de clique.

Medição da calibração candidata propagada (`cal003`), em jardas no sistema de campo do replay:
- Ao longo do campo: pontos na linha de 20 jd com erro +0,27, +0,18 (285) e +0,28, +0,05 (295); na linha de 30 jd, +0,13, −0,10 (285) e +0,14, −0,11 (295). RMS ≈0,17 jd; máximo 0,28 jd.
- A distância entre as linhas 20 e 30 mede 9,79 e 9,85 jd (esperado 10): leve compressão de ≈2%.
- Lateral (linha lateral superior, deveria ter x constante): os dois pontos de cada quadro ficam a 0,7 e 0,4 jd um do outro, e a média muda de 0,34 (285) para 0,64 (295); a incerteza de clique em uma linha distante é da mesma ordem.

A calibração suavizada (cúbica entre 270 e 311) não é melhor: erros ao longo do campo equivalentes (máximo 0,35 jd), distância entre linhas 9,82/9,77 jd e consistência lateral pior (média 0,10 em 285 e 1,02 em 295). Conclusão: não adotar a suavização; a calibração candidata é utilizável nesses dois quadros com erro da ordem de 0,3 jd ao longo do campo e 0,5–0,7 jd lateralmente (inclui o erro de clique). Isso é verificação em dois quadros, não certificação da calibração em todo o trecho.

Consequência para o replay: a calibração não é o fator que limita a continuidade. O ruído dominante nos pontos vindos de caixas é a estimativa de pé (0,5–0,9 jd). A conversão do replay `006` permanece a melhor candidata. Sem build, push, Vertex ou custo externo.

## Ruído de pé: filtro de mediana e contatos humanos como autoridade (`vqc-d05-field-replay-009`)

Duas mudanças no construtor privado do replay (`work/build-d05-field-replay-9.py`; a substituição não altera o contrato).

1. Filtro de mediana centrado de 5 quadros, só nos pés estimados da base de caixas de rastros candidatos, no espaço do campo, por atleta e só entre quadros consecutivos com ponto; com menos de 3 pontos na janela o valor bruto permanece. Não preenche lacunas.
2. A trava de 12 jd/s passou a tratar contatos com o solo marcados por humano e âncoras humanas como autoridade: em conflito, descarta-se o vizinho baseado em caixa. Antes, os contatos mais precisos eram descartados por destoar dos vizinhos enviesados (por exemplo, no quadro 151 dez contatos humanos foram perdidos).

Resultado (mesmos dados): 006 → 008 (só filtro) → 009 (filtro e autoridade). Descartes por velocidade 318 → 278 → 283; mediana da velocidade entre quadros consecutivos 0,32 → 0,17 → 0,17 jd/s; p95 8,2 → 7,6 → 7,7 jd/s. Atletas por quadro em 151/174/219: 11/19/7 → 11/17/6 → 20/20/13. Contatos humanos mantidos: 27 → 24 → 43. O filtro reduz o ruído quadro a quadro, mas não o viés: a distância mediana dos pés estimados ao pé humano mais próximo continua em ≈0,5–0,9 jd (amostra de 3–5 pontos por quadro), igual antes e depois do filtro.

Viés da base da caixa: nas caixas do rastreador (e não nas do detector, onde se mediram os 0,11 de altura usados na correção) a mediana de dy/h entre o pé humano e a base da caixa é ≈0,01 com MAD 0,13 (n=10), ou seja, a correção de 0,11 pode estar sobrecorrigindo caixas de fluxo em ≈0,1 altura (≈0,2 jd). A amostra é pequena demais para mudar o parâmetro, e a dispersão (MAD ≈0,13 altura ≈0,25 jd, mais viés lateral de ≈−0,13 altura) é a causa provável dos 0,5–0,9 jd. Nada foi alterado nesse parâmetro. Reduzir esse erro exige mais contatos humanos de pé ou detecção de pose, não mais filtragem.

Limites: sem bola; identidade candidata fora das âncoras; calibração verificada só em 285 e 295; trecho pós-contato só para nove atletas. Sem Vertex, build, deploy ou custo externo.

## Bola: marcações humanas e replay `vqc-d05-field-replay-010`

Detecção automática descartada. O YOLOX-s COCO local (classe `sports ball`, tiles de 320 px ampliados 2×) não produz nenhum candidato a menos de 0,02 da bola marcada pelo treinador no quadro174; os melhores candidatos estavam em outros pontos (linha lateral). Com um único ponto de verdade não há como medir acerto de nenhum detector. Nenhum peso foi baixado.

Marcações humanas (`VQC-D05-BALL-HUMAN-MARKS-01`, 31 quadros: 120, 150, 170, 174 e de 5 em 5 de 179 a 309; página local privada; cópia em `vqc-d05-ball-marks-001/answers.json`). Resultado: 16 quadros confirmados, 1 de referência (174, marcação anterior do snap) e 14 não visíveis (120, 150, 170, 179, 214, 219, 224, 249, 254 e 289–309). Os não visíveis permanecem lacunas. Quadros confirmados: 184–209, 229–244 e 259–284. SHA-256 e PTS conferem com o manifest.

Conversão. Cada ponto é o ponto de imagem da bola projetado no plano do chão com a mesma homografia e a origem fixa na bola do snap (o ponto do quadro174 sai em (0, 0) por construção). A origem não acompanha a bola. Não há correção de altura: bola segurada ou no ar não está no plano do chão, e o erro de paralaxe é maior que o dos pés e não foi medido. Velocidades implícitas entre marcações a 5 quadros: 1–2 jd/s nos trechos 194–209 e 259–284 (bola carregada), 10,5 jd/s em 184→189 e 23–30 jd/s em 229→244 (compatível com um passe, mas inclui a paralaxe de uma bola no ar).

Contrato. `basis` ganhou `BALL_IMAGE_POINT_PROJECTED_TO_GROUND_PLANE`. `replayAt` passou a interpolar a bola entre marcações dentro da janela de 0,2 s e do mesmo segmento de câmera, mesmo sem ponto da bola nos quadros intermediários, e também em instante exato de um quadro sem marca própria; jogadores continuam sem ponte sobre quadros ausentes, e marcações separadas por mais de 0,2 s deixam lacuna. Dois testes (cobertos no teste novo). Suíte Node completa e lint aprovados.

Cobertura resultante da bola: 5,800 s (snap), 6,13–6,97 s, 7,63–8,13 s e 8,63–9,47 s, mais os instantes interpolados entre marcações a 5 quadros. Do snap até 6,13 s a bola está sem posição (jogador a esconde), e depois do quadro 284 a bola fica sem marcação. Limites: ponto de imagem, não contato com o solo; sem altura; identidade de quem a carrega não determinada; sem Vertex, build, deploy ou custo externo.

## Conferência de C14 e C12 no quadro 311 (resposta do treinador)

`VQC-D05-C14-CHECK-01` (cópia privada em `vqc-d05-c14-check-001/answers.json`): C14, `UNSURE` — só o capacete aparece e está coberto por um jogador de branco; o clique anterior tinha caído nesse jogador. C12, novo ponto confirmado em (0,4831; 0,3399), a ≈1,5 px do anterior. Replay `011`: ponto de C14 em 311 removido sem substituição (C14 termina em 9,5 s), C12 atualizado (0,1 jd), demais pontos inalterados (≤0,01 jd por mudança da altura mediana). Os artefatos anteriores (`004`–`010`, pontes e reinícios com o clique antigo) permanecem preservados e não foram reescritos; a ponte 285→311 de C14 já não era usada no replay. Schema válido. Sem Vertex, build, deploy ou custo externo.
