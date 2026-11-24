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
