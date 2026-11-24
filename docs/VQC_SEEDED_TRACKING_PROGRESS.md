# Rastreamento a partir da inicialização humana — progresso local

Data: 2026-11-24. Escritor: Codex. Branch: codex/evidence-field-replay, baseada em 28e033b. Depende dos PRs de reconciliação e censo (#155 e #156).

## Problema e comportamento implementado

O ROI óptico anterior reselecionava características dentro da caixa e podia capturar pintura do campo. Transformar repetidamente os cantos de um retângulo e calcular seu envelope também podia ampliar a caixa. A revisão humana confirmou que os22 jogadores iniciais estavam corretos: essa observação não deve ser apagada por falhas posteriores.

`scripts/seeded_person_tracking.py` mantém características persistentes, começa perto do clique humano de torso, reduz gramado na máscara, atualiza centro/escala sem acumular envelopes e usa detecções independentes com associação mútua um-a-um. Empates não são resolvidos arbitrariamente. A ausência de uma detecção não apaga um fluxo ainda contínuo; se as características se perdem, a posição fica sem solução até uma recuperação candidata. Calibração opcional ajuda a prever pan/zoom durante a recuperação. Nenhuma recuperação confirma identidade automaticamente.

As caixas originais e cliques de torso são imutáveis. Observações posteriores são candidatas separadas, com motivos de suporte/perda. Câmera, contato entre jogadores e detecção parcial ainda podem causar erros. A calibração candidata é utilizada apenas para associação visual: não certifica posições no solo ou erro em jardas. Torso/centro da caixa nunca é promovido a pé observado. O módulo não escreve no SnapMaster, QC, motion, analytics ou Firestore.

## Evidência local no D05 DEVELOPMENT

Experimentos privados estão fora do repositório. A imagem da inicialização humana anterior foi vinculada ao quadro120 (4,000s) por igualdade de todos os pixels. As22 caixas e22 cliques de torso foram preservados exatamente. O processamento inclui381 quadros e68 quadros-chave de detecção com pesos locais existentes; nenhum peso foi baixado. Fonte, modelo, código executado e quadros têm hashes registrados nos artefatos privados.

Na inspeção do trecho crítico, C03/C12 deixam de permanecer no fundo e acompanham os atletas. Isso é diagnóstico visual do implementador, não uma nova validação do treinador. O snap produz21 propostas e uma posição sem solução. O pós-snap contém2252 propostas em4532 oportunidades, incluindo42 tentativas de recuperação apoiadas por detecção/associação. Esses números medem disponibilidade das propostas, não acurácia de identidade.174 observações nos quadros-chave foram sinalizadas como ambíguas pelo gate independente; os dados brutos e os trechos anteriores são preservados.

Não há validação completa de todos os IDs ao longo da jogada. A bola ainda não tem rastro. A sequência não está liberada como animação realista homologada. Não foi solicitado ao treinador que refizesse suas marcações; as correções existentes foram preservadas.

## Contratos e verificação

- Não houve alteração de persistência. O módulo é um produtor offline de candidatos; não é executado pela API de produção.
- Testes Python offline:118 executados,116 aprovados,2 pulados,zero falhas. Incluem regressões de preservação da inicialização, rotações repetidas, associação ambígua, perda sem congelamento, falha de detector sem apagar fluxo contínuo e previsão com pan/zoom.
- Testes Node:1639 executados,1612 aprovados,27 pulados,zero falhas. Lint aprovado. A prévia comparativa foi codificada e decodificada em381 quadros.
- Nenhum build, deploy, chamada Vertex, treinamento, upload ou uso de HOLDOUT/Clip002. Custos externos:zero.

## Próximos passos técnicos

Medir os erros nos trechos ainda ambíguos com as observações existentes; avaliar associação e recuperação sem mudanças de identidade silenciosas. Só depois integrar observações de contato com o solo, bola e calibração revisada à prévia temporal do campinho. Não preencher perdas por trajetórias inventadas. A inicialização humana correta permanece como referência em todas as versões.

## Continuação: contatos e referências humanas existentes

As detecções de recortes podem produzir fragmentos sobrepostos da mesma pessoa. O rastreador agora agrupa observações aninhadas como hipóteses de duplicação antes da associação. Isso não certifica que cada grupo é uma pessoa distinta. Quando um rastro apoiado por detecção e outro seguindo fluxo disputam a mesma observação, o segundo não continua silenciosamente com ela. Se nenhum tem propriedade distinta, ambos ficam em conflito candidato. A proposta observada continua no histórico, mas não atualiza a âncora de recuperação: a tentativa seguinte parte da última observação consistente.

As66 posições humanas existentes nos quadros151,174 e219 também são consumidas como restrições de posição. Os IDs locais dessas marcações não são considerados iguais aos IDs dos rastros. Somente associações mútuas sem empate geram uma ROI candidata ajustada à posição humana. O ponto humano original e seu ID são preservados separadamente; a identidade no rastro continua sem aprovação automática. A inicialização humana de22 jogadores permanece imutável.

No experimento local seguinte,37 observações foram associadas (16 pré-snap,13 no snap,8 pós-snap). O pós-snap teve38 recuperações candidatas e seis eventos de disputa sinalizados. Essas contagens não são taxas de acerto e não demonstram que a continuidade completa foi resolvida. Persistem oclusões, perdas e associações incertas. Nenhuma nova marcação do treinador foi solicitada, nenhum dado foi apagado e nenhum rastro foi publicado no staging.

Verificação desta etapa:121 testes Python offline,119 aprovados e2 pulados,zero falhas; os oito testes específicos do módulo passaram. Regressões cobrem duplicatas de recortes, propriedade única de observação e uso de posição humana sem equivalência de IDs. A suíte TypeScript não foi repetida nesta etapa exclusivamente Python. Sem build, deploy, Vertex ou custos externos.

## Continuação: perdas, oclusões e prioridade da continuidade visual

Esta etapa altera somente o produtor offline Python, seus testes sintéticos e este registro. Os números das etapas anteriores descrevem versões preservadas, não a disponibilidade ou precisão da versão atual. As22 caixas e22 cliques humanos iniciais continuam imutáveis.

Foram corrigidas quatro causas de falha:

- A janela de recuperação usava o último suporte do detector, mesmo quando havia evidência visual contínua muito mais recente. Agora conta a partir da última caixa observada por imagem. A falta de uma detecção continua sem significar ausência do jogador.
- Uma detecção larga cobrindo dois atletas distintos podia invalidar os dois fluxos. A disputa exige convergência das caixas e dos centros; uma detecção grosseira, sozinha, não apaga trajetórias distintas.
- Uma associação de recuperação podia ganhar propriedade de uma pessoa já seguida por outro rastro contínuo. A recuperação agora é recusada quando a observação cobre essa previsão visual existente. A continuidade do outro rastro é preservada; a preferência numérica de aparência/geometria não transfere seu ID.
- Dois IDs perdidos com suporte plausível para a mesma pessoa podiam ser separados apenas pela vantagem no custo. Agora ficam em disputa explícita, com `competingTrackIds`. O vencimento da janela do rival não resolve a disputa. Uma posição humana sem vínculo explícito de identidade também não a resolve. O produtor atual não tem um mecanismo para resolver automaticamente essa disputa persistente: isso exige evidência adicional de identidade e uma regra própria de aceitação.

`backfill_visual_gaps` produz patches separados para lacunas curtas, limitadas por padrão a12 quadros. Executa fluxo real para trás, teste de ida/volta dos pixels, consistência de aparência e concordância geométrica com a observação anterior. Recusa intervalos sem suporte recente, conflitos de identidade conhecidos, concorrência com outras caixas ou quadros fora de ordem. Não interpola posições nem modifica o histórico recebido. Os resultados são `BACKWARD_IMAGE_FLOW_CANDIDATE`, sem aprovação de identidade. Um teste com o atleta inteiramente encoberto rejeita o preenchimento.

As perdas agora distinguem hipóteses de saída da imagem, suporte visual ambíguo, perda de características e disputa entre IDs. Esses motivos são diagnósticos candidatos; não confirmam visibilidade, ausência física ou identidade. Foram acrescentados `framesSinceLastVisualObservation`, `framesSinceLastIndependentSupport` e, quando aplicável, `competingTrackIds`. O parâmetro opcional `clip=False` da previsão de câmera serve ao diagnóstico de saída do quadro, sem transformar a previsão em observação. Não houve mudança no contrato da API, em Firestore ou na persistência do produto.

Foram comparados dois detectores já existentes na máquina, sem instalação, download ou rede. No único quadro inicial com22 caixas humanas, a associação um-a-um com IoU de pelo menos0,5 encontrou16 correspondências com o detector anterior e17 com o alternativo. Isso não mede rastreamento ao longo da jogada. O alternativo é um peso genérico local YOLO11; a pasta em que estava guardado não comprova especialização em futebol. O runtime local informa licença AGPL-3.0. Ele foi usado apenas em diagnóstico privado separado, com conexões bloqueadas, e não foi integrado ou redistribuído no repositório. O experimento mostrou que mais caixas disponíveis podem coexistir com possíveis trocas de ID; não houve seleção de um detector de produção baseada nessa contagem.

Os artefatos privados preservam hashes do vídeo, imagens, inicialização, referências, detector e código efetivamente executado. As versões sem as novas proteções também permanecem disponíveis para comparação. Os vídeos comparativos são material diagnóstico, não um novo painel de marcação ou uma tarefa de reanotação para o treinador.

Persistem perdas extensas após o snap e possíveis associações incorretas. As proteções podem aumentar a quantidade de posições sem solução ao recusar recuperações plausíveis, porém ambíguas. A bola ainda não tem rastro e o centro de uma caixa não é contato com o solo. Esta etapa não libera a animação completa do campinho nem demonstra precisão tática. O próximo trabalho técnico é associar segmentos ao longo de múltiplos quadros com evidência independente de identidade, mantendo a incerteza durante oclusões reais.

Resultados finais privados desta etapa, sobre381 quadros e22 rastros:

| Experimento | Pré-snap sem solução /3828 | Snap sem solução /22 | Pós-snap sem solução /4532 | Posições adicionais por fluxo para trás |
| --- | ---: | ---: | ---: | ---: |
| Detector anterior, proteções atuais (`020`) | 323 | 3 | 2880 | 9, em3 intervalos |
| Detector alternativo, diagnóstico separado (`021`) | 289 | 1 | 2580 | 6, em1 intervalo |

O aumento de lacunas frente a algumas versões intermediárias é explícito: posições de recuperações disputadas deixaram de ser apresentadas como continuidade de um ID. Esses números são disponibilidade de propostas por jogador/quadro, não taxa de acerto. A inspeção do caso C01/C02 no experimento alternativo mostrou C02 preservado nos quadros252 e311; a recuperação de C01 sobre essa pessoa foi recusada. Isso verifica esse comportamento local, sem homologar os demais IDs ou a jogada inteira. As22 caixas e22 cliques iniciais foram conferidos exatamente nos dois experimentos. Ambos os vídeos comparativos foram codificados e decodificados em381 quadros.

Verificação final: `python -m unittest discover -s tests -p "test_offline_*.py" -v` executou133 testes,131 aprovados,2 pulados e zero falhas. Os20 testes específicos do rastreador passaram, incluindo recuperação após encobrimento breve, concorrência de IDs perdidos, proteção de um fluxo contínuo contra outro ID, persistência da disputa após expiração da janela e rejeição de posição humana sem vínculo de identidade como solução do conflito. `git diff --check` passou. Node/lint não foram repetidos nesta etapa exclusivamente Python; os resultados anteriores não são CI do novo SHA. Sem push, build, deploy, Vertex, treinamento, upload ou uso de Clip002/HOLDOUT. Custos externos:zero.

## Continuação: máscara de uniformes amarelos e trava de escala do fluxo

Esta etapa altera somente o produtor offline Python, seus testes sintéticos e este registro. As22 caixas e22 cliques iniciais continuam imutáveis (conferidos nos quatro experimentos novos). Sem Vertex, build, deploy, push, treinamento, upload, Clip002 ou HOLDOUT. Custos externos:zero.

Causa medida: `foreground()` removia como gramado os pixels de matiz 28–95 (OpenCV). No D05 o gramado concentra-se em 41–60 e o amarelo dos uniformes do Michigan em 28–40. Os atletas amarelos perdiam máscara, características e histograma: C13 tinha470 pixels de primeiro plano e9 características no seed. O limite inferior agora é `GRASS_HUE_MIN=40`.

Efeito colateral observado e tratado: só com a nova máscara (`024`) o rastro C20 cresceu por fluxo até8× a área do seed dentro do bolo de jogadores (121 quadros acima de2,2×; no `020`, 0). Foi acrescentado `scale_drifted`: um fluxo cuja área, relativa à última caixa ancorada (detector ou posição humana), difere de0,4–2,5× da mediana dos demais rastros é tratado como perda. A comparação com a mediana evita tratar zoom real de câmera como deriva; com menos de3 outros rastros não há estimativa de zoom e a trava não atua. Uma primeira versão comparando só com a própria âncora (`028`) removia rastros legítimos sob zoom do replay (C04 no quadro360) e foi descartada.

Resultados privados (mesmo vídeo, mesmas detecções e calibrações; código com SHA-256 `992b8c61…f1e75` nos artefatos `030`–`033`):

| Experimento | Pré-snap sem solução /3828 | Snap /22 | Pós-snap /4532 | Quadros/ID com caixa | Pares de IDs na mesma pessoa (IoU>0,5) | Caixas >2,2× o seed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `020` anterior, detector anterior | 323 | 3 | 2880 | 5176 | 6 | 11 |
| `032` novo, detector anterior | 178 | 1 | 2358 | 5845 | 0 | 63 |
| `021` anterior, detector alternativo | 289 | 1 | 2580 | 5512 | 6 | 147 |
| `033` novo, detector alternativo (só diagnóstico) | 156 | 0 | 2385 | 5841 | 16 | 15 |

Esses números são disponibilidade e sanidade de caixa, não acerto. Entre `020` e `032`, nos quadros em que ambos têm caixa, 153 quadros discordam (IoU<0,3), principalmente C17 (62), C18 e C19 (29 cada) e C20 (16). Houve1019 quadros/ID novos e350 perdidos (C16 153 a partir do quadro219, C12 77, C04 32). Na inspeção visual do quadro260, C15 e C17 aparecem trocados entre os dois experimentos; não há evidência independente para decidir qual está certo, portanto isso é uma troca potencial não resolvida. O quadro276 mostra caixas ajustadas sobre atletas amarelos que o `020` não acompanhava, e o quadro219 mostra C13 sobre um atleta amarelo isolado. Isso é diagnóstico visual do implementador, não validação.

Medição auxiliar, com premissa NÃO verificada: os IDs locais das marcações humanas têm o mesmo conjunto nos quadros151,174 e219, mas nenhum documento afirma que o mesmo ID local seja a mesma pessoa nos três. Supondo que seja, o mapeamento C→ID local foi derivado no quadro151 (18 de22) e testado depois. No quadro219: `020` 8 no mesmo ID, 2 em outro, 8 sem posição clara; `032` 9/4/5; `021` 9/6/4; `033` 10/5/4. Amostra pequena e premissa frágil: não demonstra melhora de identidade nem piora conclusiva. Algumas das associações em outro ID são `HUMAN_POSITION_ASSOCIATION_CANDIDATE` (por exemplo C17 em ambos os experimentos), o que sugere inspecionar `match_ground_anchors` em seguida.

Problema anterior confirmado: nos quadros finais a gravação de tela exibe os controles do reprodutor; no quadro360 os rastros C02 e C05 (também no `020`) ficam sobre a miniatura da interface, não sobre atletas. Não foi tratado nesta etapa.

Verificação: 22 testes do módulo (positivo e negativo para máscara e trava de escala) e suíte offline completa aprovados; `git diff --check` passou. A suíte reportou1 teste pulado (a etapa anterior registrou2; não investigado). Node/lint não repetidos. Nenhuma animação foi liberada; bola sem rastro; torso/centro da caixa não é pé. Próximo passo técnico: inspecionar a troca C15/C17 e as associações de posição humana por quadro (180–260) e mascarar a região da interface do reprodutor antes de tratar as disputas persistentes C08–C11/C18–C22 (1110 quadros/ID) com associação multi-quadro.

## Continuação: troca C15/C17 e correção de detector sem sobreposição com o fluxo

Investigação privada (quadros228–252, recortes lado a lado do `020` e `032`). C17 era idêntico nos dois até o quadro228, sobre o atleta isolado à direita do bolo. No quadro240 do `032`, uma associação por detector moveu C17 para o atleta vizinho (distância ≈0,6 diagonal da previsão do fluxo, sem sobreposição) e, no quadro252, C15 passou a ocupar o atleta original. No `020` o fluxo contínuo de C17 permaneceu no mesmo atleta. Isso é inspeção visual do implementador, não validação do treinador. A causa foi a associação de detecção aceitar uma caixa sem sobreposição com a previsão de um rastro ainda contínuo (a nova máscara alterou os histogramas e expôs o caso).

Correção: `correction_overlaps_flow` exige IoU≥0,2 entre a previsão do fluxo contínuo e a detecção; um rastro perdido (sem previsão) continua livre para recuperação. Teste positivo/negativo incluído. Experimentos `034`–`037` (código com novo SHA registrado nos artefatos): C17 volta a acompanhar o mesmo atleta do `020` nos quadros240, 252 e276 (≈0,81/0,79/0,80 em x) e C15 não assume mais o atleta de C17. Disponibilidade ao fim (`036`): 5809 quadros/ID com caixa, zero pares de IDs na mesma pessoa; detector alternativo (`037`, diagnóstico) 5839 e15 pares. A medição auxiliar no quadro219 não mudou (9 no mesmo ID, 4 em outro, 5 sem posição clara), pois os desvios restantes vêm de `HUMAN_POSITION_ASSOCIATION_CANDIDATE`, ainda por investigar. C15 nos quadros228–246 ainda cobre dois linemen em contato; não resolvido. Sem build, push, Vertex ou custo externo.

## Continuação: correção da medição auxiliar e interface do reprodutor

Correção de um registro anterior. A medição auxiliar do quadro219 supunha que um ID local humano designa a mesma pessoa em151, 174 e219. As associações de posição humana de151 e174 coincidem em todos os16 rastros comuns, mas no quadro219 o atleta isolado à direita, que em174 é O3 (e é C17 com continuidade visual limpa desde o quadro120), aparece marcado como O4. Ou os IDs locais não são estáveis entre quadros, ou dois atletas trocaram de lugar, o que a imagem não sugere. Portanto a premissa não se sustenta e as "associações em outro ID" no219 não devem ser lidas como erros do rastreador. Os IDs locais continuam sem valor de identidade temporal; nenhum código usa essa premissa.

Interface do reprodutor: nos quadros338–362 a gravação mostra uma faixa escura de controles na parte inferior; rastros ficavam sobre a miniatura. `ui_overlay_top` detecta a faixa (mais de20% de pixels escuros abaixo de86% da altura) e, enquanto presente, previsões de fluxo e detecções com centro nela são descartadas. No `036` havia15 caixas com centro nessa região naqueles quadros; no `040`, zero. Quadros/ID com caixa: 5809→5778; zero pares de IDs na mesma pessoa; as22 caixas iniciais permanecem exatas. Teste positivo e negativo incluído. Jogadores que de fato estejam atrás da faixa ficam sem solução, sem inferência.

Não resolvido: a caixa de C15 nos quadros228–246 sobre dois linemen em contato (sem evidência independente para separar); as disputas persistentes C08–C11 e C18–C22; bola sem rastro. Sem build, push, Vertex ou custo externo.

## Continuação: disputas persistentes — grupos explícitos, sem resolvedor

Medição (experimento `040`, privado). Os IDs em disputa estavam, na última observação antes de perder o fluxo (quadros196–225), a 0,25–0,95 diagonais de caixa uns dos outros (por exemplo C18/C19 0,24; C08/C09 0,47; C10/C11 0,59). Com caixas sobrepostas, nenhuma permutação de IDs é separável pela geometria, e a janela de recuperação (no máximo45 quadros) expira muito antes de o grupo se separar. Nada disponível distingue companheiros de equipe: uniformes iguais, IDs locais humanos sem valor de identidade temporal (seção anterior), posições humanas sem vínculo de ID. Resolver o grupo escolhendo a permutação de menor custo seria precisamente o que o registro proíbe; portanto nenhum resolvedor foi implementado.

Em vez disso, `dispute_groups` agrupa IDs ligados por `competingTrackIds` e informa primeiro/último quadro e a separação mínima entre pares (em diagonais de caixa), com status `UNRESOLVED_NO_INDEPENDENT_IDENTITY_EVIDENCE`. É só relatório; não altera os rastros. Aplicado aos experimentos privados: `040` (detector anterior) tem dois grupos: {C07,C08,C09,C10,C11,C16,C20} do quadro198 ao380 (separação mínima0,44) e {C12,C14} do276 ao380 (1,18). `041` (alternativo, diagnóstico) tem um grupo {C08,C09,C10} do228 ao380 (0,78). O grupo C18/C19/C22 do `020` não aparece mais no `040`.

Consequência para o campinho: dentro de um grupo, a identidade por jogador é desconhecida e o replay deve tratar o grupo como não rotulado, sem desenhar o ID. O que destrava um grupo é evidência nova e independente (por exemplo, confirmação humana apenas desses poucos atletas em um quadro após a separação, ou número da camisa legível), não mais cálculo sobre os mesmos quadros. Teste positivo/negativo incluído. Sem build, push, Vertex ou custo externo.

## Continuação: confirmação humana mínima dos grupos em disputa

Protocolo preparado (ferramenta local privada, fora do Git; quadros não enviados a nenhum serviço): nove atletas — {C07,C08,C09,C10,C11,C16,C20} e {C12,C14}. Para cada um, a página mostra a marcação inicial já feita (quadro120) e a última observação do rastreador, e pede um clique de torso em um quadro posterior ao contato (padrão 276; navegável de196 a311). «Não consigo identificar» é resposta válida e não é tratada como erro. A saída registra quadro, SHA-256 do quadro, PTS e ponto, com semântica de confirmação em quadros isolados, não trajetória. Nada é reescrito; as22 marcações iniciais não são pedidas de novo. Uso previsto das respostas: reiniciar o rastreio de cada ID confirmado a partir do quadro marcado (candidato, com a confirmação humana como âncora explícita de ID) e comparar com o fluxo já existente, sem apagar o histórico.

## Continuação: respostas da confirmação humana (D05, quadro311)

O treinador confirmou os nove atletas dos grupos em disputa, todos no quadro311 (PTS10,366667), sem usar «não consigo identificar». O arquivo foi validado contra o manifest: SHA-256 e PTS do quadro e SHA-256 do vídeo conferem. Os cliques foram plotados e caem em atletas plausíveis. As22 marcações iniciais e os experimentos anteriores permanecem intactos. Cada resposta é confirmação em um quadro isolado, não trajetória.

Reinício a partir da confirmação (experimento privado `vqc-d05-confirmed-reseed-001`, código com SHA-256 registrado; seeds: caixa da detecção que contém o clique para C08, C10, C20, C12 e C14; para C07, C09, C11 e C16 não havia detecção e a caixa é um tamanho mediano estimado em torno do clique, rotulado `ESTIMATED_SIZE_AROUND_HUMAN_CLICK`). Rastreio para frente (311→380) e para trás (311→196), só estes nove, sem aprovar identidade fora do quadro311.

Teste independente de continuidade: o fluxo para trás a partir da posição confirmada chega à última caixa conhecida do mesmo ID antes do contato apenas em dois casos: C07 (quadro200, IoU0,38) e C09 (quadro225, IoU0,52); em C07 as5 e em C09 as30 sobreposições com o candidato anterior concordam (IoU≥0,3). Isso é corroboração de continuidade para esses dois IDs, sem ser homologação do trecho inteiro. Nos outros sete o fluxo se perde antes de atravessar o contato; neles só a posição no quadro311 é confirmada. Em C12 as caixas obtidas para trás discordam do candidato anterior (5 de24 sobreposições concordam) e a divergência não está resolvida.

Consequência: nos quadros311 o replay pode usar as nove posições como identidade confirmada por humano, apenas naquele quadro; a continuação adiante é candidata. O intervalo de contato (≈196–311) continua sem identidade para sete dos nove. Sem build, push, Vertex ou custo externo.

## Continuação: segunda rodada de confirmação humana e pontes entre âncoras

O treinador confirmou os nove atletas nos quadros240, 260 e285 (27 respostas, nenhuma «não identificado»); com o quadro311 são quatro âncoras por atleta. SHA-256 e PTS de todos os quadros e o SHA-256 do vídeo conferem com o manifest. Cada resposta é uma confirmação em quadro isolado; as22 marcações iniciais e os experimentos anteriores permanecem intactos.

Experimento privado `vqc-d05-anchor-bridges-001` (código com SHA-256 registrado). Para cada trecho entre âncoras consecutivas (240→260, 260→285, 285→311) o rastreador foi executado para frente, a partir da âncora inicial, e para trás, a partir da final, só com os nove atletas. Critério: a caixa que chega ao quadro oposto contém o clique humano daquele atleta e nenhum clique de outro atleta. As caixas das âncoras vêm do tamanho mediano de detecções próximas, não de anotação humana.

Resultado nos27 trechos (9 atletas×3): 11 chegam ao clique correto nos dois sentidos; 7 em um só; 9 em nenhum (perda ou caixa que cobre outro atleta confirmado). Por atleta (dois sentidos/um/nenhum): C16 3/0/0; C09 2/0/1; C14 2/0/1; C07 1/0/2; C10 1/2/0; C12 1/1/1; C20 1/1/1; C08 0/2/1; C11 0/1/2. Dois trechos nos dois sentidos são a corroboração mais forte (extremos humanos independentes); trechos de um sentido e os sem chegada continuam candidatos ou lacunas. Limite do teste: conter o clique em uma caixa com tamanho estimado é uma condição fraca em aglomerações; por isso a presença de outro clique confirmado na caixa conta como ambígua.

O intervalo anterior (última observação pré-contato→quadro240) e a continuação311→380 ainda não foram ligados. Nenhuma trajetória foi promovida a aprovada; fora dos quadros confirmados a identidade segue candidata. Sem build, push, Vertex ou custo externo.

## Continuação: ligação dos extremos (pré-contato→240 e 311→380)

Experimento privado `vqc-d05-anchor-bridges-002` (código com SHA-256 registrado; só os nove atletas; sem alterar histórico).

Pré-contato→quadro240: para cada atleta, fluxo para trás a partir do clique do quadro240 até a última caixa que o rastreador tinha antes do contato (IoU≥0,3 com ela) e fluxo para frente a partir dessa caixa até o quadro240 (a caixa deve conter o clique humano e nenhum outro). Nos dois sentidos: C09 (última observação no quadro225, IoU0,52). C12 também passa, mas a lacuna é de um quadro (239→240) e não é prova relevante. Só para frente: C07 (200→240), C14 (239→240, lacuna de um quadro). Só para trás: C08 (205, IoU0,47). Nenhum sentido: C10, C11, C16, C20. Esta última caixa pré-contato é candidata do rastreador, não marcação humana; portanto o teste é mais fraco que o dos trechos entre âncoras humanas.

Quadro311→380 (sem âncora humana no fim; só candidato): quadros com caixa de70: C12 70, C10 70, C20 68, C07 59, C11 48, C09 46, C14 44, C16 16, C08 15; primeira perda entre os quadros321 e364. Inspeção visual do implementador nos quadros330 e355: no330 as caixas ficam sobre atletas plausíveis; no355 (faixa de controles do reprodutor) a qualidade cai: caixa pequena de C11, e a de C12, que continua com caixa em todos os quadros, cobre jogadores da lateral, portanto suspeita. Depois de ≈340 as caixas não devem ser usadas sem nova confirmação.

Situação por atleta (identidade confirmada por humano apenas nos quadros240, 260, 285 e311; o restante candidato): contínuo confirmado nos dois sentidos de ponta a ponta não existe para nenhum atleta, portanto nenhuma trajetória inteira é liberada. As melhores cobertas são C09 (pré-contato→240 nos dois sentidos, 240→260 e285→311) e C16 (240→311 nos dois sentidos). Sem build, push, Vertex ou custo externo.
