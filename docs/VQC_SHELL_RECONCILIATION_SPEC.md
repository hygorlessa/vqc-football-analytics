# Reconciliação de shell 1-HIGH / 2-HIGH (especificação, não implementada)

Status: PROPOSTA. Nenhum código implementa esta regra ainda. Motivação: D05, onde o shell estruturado do Film Tagger (`1-HIGH`) diverge da descrição do Analista Tático (`2-HIGH`).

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

## Pendências para implementar

- Decidir onde o estado `CONTESTED` entra nas exclusões de métrica/treino (hoje só o campo `excludeFromDefinitiveMetrics` do resultado indica).
- Implementado (TESTADO COM MATERIAL SINTÉTICO): `server/analytics/shellReconciliation.ts` e `tests/vqc-shell-reconciliation.test.ts`. Ainda não ligado a persistência, API ou interface.
