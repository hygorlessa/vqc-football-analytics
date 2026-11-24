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
