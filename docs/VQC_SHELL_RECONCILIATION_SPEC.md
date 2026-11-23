# Reconciliação de shell 1-HIGH / 2-HIGH (contrato e implementação)

Status: IMPLEMENTAÇÃO PARCIAL. A reconciliação, interface e exclusão de rótulos dependentes de shell estão implementadas; demais integrações devem usar os helpers descritos abaixo. Motivação: D05, onde o shell estruturado do Film Tagger (`1-HIGH`) diverge da descrição do Analista Tático (`2-HIGH`).

## Regra

1. Comparar apenas leituras da mesma jogada, execução (`analysisRunId`/`evidenceVersion`) e fase. Registrar separadamente o valor estruturado do Film Tagger e o valor extraído da descrição do Analista Tático, cada um com sua evidência.
2. Se divergirem: classificação reconciliada `UNKNOWN`, estado `CONTESTED`, confiança no máximo `MEDIUM`, e exclusão de qualquer métrica ou treino que exija rótulo definitivo. O aviso atual da interface pode permanecer.
3. Só uma revisão humana explícita do shell naquele quadro/fase resolve o conflito. O rótulo humano vira a classificação revisada; as duas saídas dos agentes e o conflito permanecem no histórico. Marcações espaciais sozinhas não são decisão sobre 1-HIGH/2-HIGH.
4. Antes de comparar ou revisar, o protocolo fixa o que conta como high safety (profundidade mínima, posição lateral) e a janela temporal observada. Se fase ou visibilidade não permitirem a contagem, a revisão humana pode concluir `UNKNOWN`.

## Origem de cada campo

Cada valor carrega `source`: `HUMAN_OBSERVATION`, `AGENT_INFERENCE` ou `FINAL_DECISION`. Saídas originais de Tagger, Tactical e QC nunca são reescritas.

## D05

Manter `UNKNOWN / CONTESTED` até haver decisão humana específica. Referência: duas marcações de defensores a ~11 jardas no snap são evidência para o revisor, não decisão. A ausência de projeção do vídeo no campinho não impede revisar o shell nos quadros; impede apenas alegar erro espacial em jardas.

## Definições do protocolo (convenção operacional proposta, não regra universal do futebol)

- **Profundidade:** candidato a high safety se estiver pelo menos 10 jardas atrás da LOS. Profundidade isolada não determina o shell: o revisor também confirma função e disposição dos defensores. Sem referência confiável de LOS e profundidade no vídeo, registrar `INDETERMINATE`. Coordenadas do campinho ilustrativo nunca servem de medida.
- **Janela:** o shell pré-snap é classificado no último quadro antes do movimento da bola; até 0,5 s anteriores só esclarecem o que está visível nesse quadro. Rotação após o snap é observação separada e nunca substitui retroativamente o rótulo pré-snap.

## Registro versionado

Campos: `schema_version`; identificação de clipe, snap e execução (`analysisRunId`, `evidenceVersion`); `phase`; `observation_window`; versão das definições; as duas leituras originais (Tagger, Tactical) com proveniência; estado reconciliado; limite de confiança; evidências.

Decisão humana (campos próprios): rótulo (`1-HIGH`, `2-HIGH` ou `UNKNOWN`), revisor, instante do quadro, justificativa, data. Decisão nova acrescenta um registro; nunca apaga o conflito original.

## Testes essenciais

1. Divergência vira `UNKNOWN / CONTESTED` com confiança <= MEDIUM.
2. Marcações espaciais não resolvem o conflito.
3. Leituras de fases ou execuções diferentes não são reconciliadas entre si.
4. Decisão humana explícita pode resolver ou manter `UNKNOWN`.
5. Evidência insuficiente (LOS/visibilidade) impede rótulo definitivo (`INDETERMINATE`).
6. Entradas inválidas: execução misturada, rótulo humano sem fase ou sem instante de quadro, decisão que sobrescreve registro anterior.

D05 permanece `UNKNOWN / CONTESTED` enquanto a revisão humana do shell não existir.

## Integrações e limites

- `shellExcludedFromDefinitiveUse(snap)` aplica a decisão somente ao shell da execução atual (`currentAnalysisRunId` + `evidenceVersion`). Sem registro dessa execução, mantém o comportamento legado.
- Métricas de tendências excluem a amostra quando `shellPre` participa como condição ou resultado. Métricas de outras dimensões continuam elegíveis, pois o conflito de shell não invalida automaticamente personnel, play type ou coverage.
- Batches de treino cujo alvo explicitamente requer shell devem filtrar com `usableForShellTraining`; batches de outros rótulos usam o gate geral e não perdem exemplos por um conflito não relacionado.
- O agregador de live run/pass e Formation Counter-Matrix não dependem de shell e não excluem essas jogadas por esse motivo.
- Revisão humana `HUMAN_RESOLVED` habilita o rótulo shell da execução; `HUMAN_UNKNOWN`, `CONTESTED` e `INSUFFICIENT` continuam fora das métricas e treino de shell definitivo.

## Proposta: câmera móvel e referência LOS no campinho

- Em referência humana, `STATIC` só deve ser aceito se a câmera mantiver enquadramento e escala estáveis durante toda a janela anotada. Pan, zoom, corte ou perspectiva variável exigem `MOVING` ou `UNKNOWN`, com intervalo temporal e nota do revisor. Não copiar coordenadas entre quadros como evidência de movimento do jogador.
- Uma marcação em quadro com câmera móvel permanece válida como observação 2D daquele quadro, identificada por frame, revisão e geometria original; não deve ser comparada como jardas sem calibração independente por quadro (linhas visíveis, homografia validada e erro reportado). A projeção de atletas deve ser desabilitada quando essa calibração não existir.
- “LOS 20” no campinho deve vir do campo estruturado `yardLine`/posição da bola do snap, com origem e status de validação explícitos. Se `yardLine` for ausente, legado ou inconsistente com a bola/linha visível, mostrar `LOS UNKNOWN` ou `LOS ~20 (revisar)`, nunca uma coordenada exata inferida do desenho do template.
- O campinho atual usa rótulos estruturados e template, não pixels do vídeo. Portanto, ele não é uma projeção geométrica e não pode sustentar métricas de distância nem avaliação de erro espacial.

O TendencyEngine/Pattern Lab usa o rotulo reconciliado para agrupamentos, numeradores e denominadores. HUMAN_RESOLVED fornece confianca especifica de shell, sem elevar a confianca da formacao nem invalidar avisos gerais do QC. Nenhuma saida original e reescrita.

prepareShellTrainingExamples prepara exemplos offline com snapId, execucao, versao de evidencia e rotulo reconciliado. Exige registro atual valido e definitivo. Nao existe pipeline de ajuste de modelo neste repositorio: isso e preparacao de exemplos sinteticos testada, nao treinamento remoto. Registros ausentes preservam o comportamento legado nas tendencias, mas nao produzem exemplos de treino. Registros atuais duplicados ou invalidos sao excluidos.

Origem atual da LOS: src/components/field/TacticalField2D.tsx contem o texto literal LOS (20 YD) no template SVG. Ele nao e calculado a partir de yardLine nem da posicao da bola no video. A mudanca para uma LOS rastreavel descrita acima e somente proposta.


## Entrega local desta integracao

Escritor: Codex, branch codex/shell-reconciliation-ui, base 9c18ca2.
Contrato: visao analitica em memoria e preparacao offline de exemplos; sem alteracao do esquema persistido.
Verificacao: npm test: 1628 testes, 1601 aprovados, 27 pulados, zero falhas; npm run lint e git diff --check aprovados. Testes sinteticos e HTTP local, sem Vertex real.
Custos externos: zero; nenhum build ou deploy. Ainda requer CI do SHA publicado, revisao do PR e teste autenticado da interface antes de publicacao autorizada.
