# VQC 7.4.5 — RF-DETR com recortes sobrepostos em regiões densas

**Status:** IMPLEMENTADO NO PR EXPERIMENTAL. Dados sintéticos em CI; **sem inferência executada sobre o CLIP024 neste commit**. Não aprovado para produção.

## Hipótese, amostra e critérios fixados antes do teste

A revisão humana `VQC-7.4.4-MANUAL-DETECTION-ERROR-REVIEW-01` do CLIP024 apontou 36 falsos negativos classificados como `CROWDING`, seis como `PARTIAL_OCCLUSION` e dois como `SMALL_PLAYER`. Dos 36 FP, 35 são pessoas não participantes segundo a revisão humana (incluindo árbitros). Os 66 TP ainda não foram revisados humanamente.

A hipótese é que o mesmo modelo RF-DETR Small, aplicado a recortes sobrepostos do JPEG original, possa recuperar atletas agrupados. Os recortes são determinados **sem consultar GOLD ou revisão humana**. Os testes neste clipe serão exploratórios: cinco frames de uma mesma sequência não são cinco jogos independentes.

Parâmetros fixados (não ajustar com base no GOLD deste clipe):
- RF-DETR Small `rfdetr==1.10.1` e o **mesmo checkpoint .pth** do baseline;
- grid de `640×640` pixels sobre **todo o frame** (ou frame menor), stride `480`, sobreposição nominal de 25%;
- score mínimo `0.35`, IoU para deduplicação `0.55`, margem de 10 pixels contra caixas truncadas em bordas internas dos recortes;
- **preservar as detecções originais exatamente** (ID, score, geometria), acrescentando somente caixas não duplicadas;
- limites: 3–10 frames, 48 tiles/frame, 180 tiles em todo o job, 80 candidatos finais/frame. Se exceder, abortar **sem truncar silenciosamente**;
- nenhum filtro de árbitro ou sideline neste experimento: será um teste separado de função/posição.

A saída respeita `VQC-7.3.2-PLAYER-DETECTIONS-01` e o SHA-256 de cada frame.
O arquivo de métricas lateral `VQC-7.4.5-DENSE-TILE-FUSION-01` contém contadores de tiles, adições, supressões, tempos e hashes; nenhum deles certifica acurácia.

## Salvaguardas

Sem downloads de pesos, instalação de pacotes, GCP, Vertex, Firestore, publicação de frames, treino, HOLDOUT ou modificação dos GOLDs. O processo de inferência bloqueia rede e exige:
- declaração DEVELOPMENT;
- checkpoint confiável, previamente verificado;
- hashes esperados tanto do checkpoint como do JSON baseline;
- verificação dos JPEGs físicos, mesmo snapId/run/evidence/hash de frame;
- todos os outputs novos e **fora do Git**.

Os scripts:
- `scripts/experiment-rfdetr-dense-tiles-development-offline.py` — preflight, crop inference, reprojeção e fusão;
- `scripts/compare-rfdetr-dense-tiles-development-offline.py` — **após** a inferência, compara detecções com o GOLD manual e os 44 FN classificados, identificando quantos foram recuperados por causa;
- `tests/test_offline_dense_tiles_pilot.py` / `tests/test_offline_dense_tiles_compare.py` — testes apenas com exemplos sintéticos.

## A. Pré-verificação no PowerShell (SEM inferência)

A validação anterior no Windows confirmou o checkpoint
SHA-256 `d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33`
e `rfdetr==1.10.1` no venv abaixo. Se o arquivo local for diferente,
**não executar**.

```powershell
$ErrorActionPreference = "Stop"
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$lab = "$env:USERPROFILE\Downloads\football-ai-lab-20261102"
$py = Join-Path $lab "football-tracking\.venv\Scripts\python.exe"
$model = Join-Path $lab "caches\rfdetr\rf-detr-small.pth"
$manifest = Join-Path $clip "dense\dense-manifest.json"
$baseline = Join-Path $clip "rfdetr-native-detections-001.json"
$expectedModel = "d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33"
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -gt 0) { throw "Worktree modificado: nao sincronizar." }
if ((git branch --show-current) -ne "experiment/roboflow-player-perception") { throw "Branch incorreta." }
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw "Falha git pull." }
foreach ($f in @($py, $model, $manifest, $baseline)) {
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "Ausente: $f" }
}
$modelSha = (Get-FileHash -LiteralPath $model -Algorithm SHA256).Hash.ToLowerInvariant()
$baseSha = (Get-FileHash -LiteralPath $baseline -Algorithm SHA256).Hash.ToLowerInvariant()
if ($modelSha -ne $expectedModel) { throw "Checkpoint mudou. Pare." }
& $py scripts/experiment-rfdetr-dense-tiles-development-offline.py `
  --manifest $manifest --baseline $baseline --model $model `
  --development-confirmed --preflight-only
if ($LASTEXITCODE -ne 0) { throw "PREFLIGHT FAILED" }
```

Status esperado: `DENSE_TILES_PREFLIGHT_READY_NOT_EXECUTED`.
Deve listar cinco frames, 102 candidatos baseline e os três hashes.
Não gera arquivos e não executa o RF-DETR.

## B. Inferência com o mesmo modelo em recortes

Execute depois do preflight sem alterar as variáveis acima. O número de
chamadas locais ao RF-DETR é maior que no baseline; o tempo depende do
hardware. Não há estimativa de tempo nem promessa de melhora.

```powershell
$ErrorActionPreference = "Stop"
$outDir = Join-Path $clip "dense-tiles-pilot-001"
if (Test-Path -LiteralPath $outDir) { throw "Destino ja existe. Nao sobrescrever." }
New-Item -ItemType Directory -Path $outDir | Out-Null
$tiled = Join-Path $outDir "rfdetr-dense-tiled-detections.json"
$metrics = Join-Path $outDir "rfdetr-dense-tiled-metrics.json"
& $py scripts/experiment-rfdetr-dense-tiles-development-offline.py `
  --manifest $manifest --baseline $baseline --model $model `
  --expected-model-sha256 $modelSha --expected-baseline-sha256 $baseSha `
  --development-confirmed --trusted-checkpoint-confirmed `
  --out $tiled --out-metrics $metrics
if ($LASTEXITCODE -ne 0) { throw "DENSE TILES FAILED. Preservar saidas parciais." }
```

Status esperado: `DEVELOPMENT_ONLY_NOT_ACCURACY_CERTIFIED`.
Os outputs foram criados em pasta privada, não no repositório.

## C. Benchmark A/B e recuperação dos 36 FN crowding

Esta etapa **somente agora** consulta o GOLD manual e o JSON de revisão.
Ajuste a variável `$review` se o arquivo exportado estiver em outra pasta.

```powershell
$ErrorActionPreference = "Stop"
$gold = Join-Path $clip "coach-gold-temporal-manual-002.json"
$baseReport = Join-Path $clip "benchmark-temporal-manual-002\rfdetr-visual.json"
$review = "$env:USERPROFILE\Downloads\vqc-clip024-manual-error-review-80-reviewed.json"
$tiledReport = Join-Path $outDir "rfdetr-dense-tiled-benchmark.json"
$compare = Join-Path $outDir "rfdetr-dense-tiled-coach-recovery.json"
foreach ($file in @($gold,$baseReport,$review,$tiled,$metrics)) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Ausente: $file" }
}
if ((Test-Path -LiteralPath $tiledReport) -or (Test-Path -LiteralPath $compare)) {
  throw "Relatorio ja existente: nao sobrescrever."
}
npm run detections:review -- $manifest $tiled
if ($LASTEXITCODE -ne 0) { throw "Deteccoes falharam na integridade." }
npm run benchmark:visual:offline -- $manifest $gold $tiled $tiledReport
if ($LASTEXITCODE -ne 0) { throw "Benchmark falhou." }
& $py scripts/compare-rfdetr-dense-tiles-development-offline.py `
  --manifest $manifest --gold $gold --baseline $baseline --tiled $tiled `
  --baseline-report $baseReport --tiled-report $tiledReport `
  --review $review --tile-metrics $metrics --out $compare `
  --development-confirmed
if ($LASTEXITCODE -ne 0) { throw "Comparador bloqueado." }
$r = Get-Content -LiteralPath $compare -Raw | ConvertFrom-Json
[pscustomobject]@{
  RecoveredFN = $r.recoveredBaselineFN
  RetainedOldTP = $r.baselineTruePositivesRetained
  LostOldTP = $r.baselineTruePositivesLost
  DeltaTP = $r.delta.tp
  DeltaFP = $r.delta.fp
  DeltaFN = $r.delta.fn
  DeltaF1 = $r.delta.f1
} | Format-List
$r.humanReviewedCauses | Format-List
```

O comparador exige hashes de manifesto, GOLD, baseline, benchmark,
revisão humana e sidecar; se algum não coincidir, para. O alvo primário
é **recuperar FN crowding** sem perder TP existentes e com menor custo
possível de FP adicionais. Compare recall/F1 e duração por frame. Mesmo
um resultado positivo **não seleciona** automaticamente esta variante.
Validar em outros clips DEVELOPMENT independentes, com outros ângulos
e configurações, antes de considerar adoção.

Para inspecionar visualmente qualquer novo erro, gere uma auditoria
em outro HTML offline com o mesmo GOLD, as detecções tiled e o benchmark
tiled. O JSON de comparação **não** incorpora JPEGs.


## Resultado real do CLIP024 (20/11/2026) — não promover

O experimento executou **40 tiles em 5 frames** e gerou **374
candidatos**, mantendo os 102 originais e acrescentando 272. Com
o mesmo GOLD independente de 110 caixas, o benchmark A/B retornou:

| Indicador | Original | Tiles |
| --- | ---: | ---: |
| TP | 66 | 109 |
| FP | 36 | 265 |
| FN | 44 | 1 |
| Precision | 64,71% | 29,14% |
| Recall | 60,00% | 99,09% |
| F1 | 62,26% | 45,04% |

Em relação ao baseline, recuperou 43/44 FN sem perder TP de GOLD:
35/36 CROWDING, 6/6 PARTIAL_OCCLUSION, 2/2 SMALL_PLAYER.
Entretanto, criou **229 FP geométricos adicionais**. Esta é uma
**geração de candidatos de alto recall**, não um detector final
mais preciso. O experimento é descritivo e não demonstra generalização.

Para superar o F1 do baseline mantendo todos os 109 TP e apenas 1 FN,
seria matematicamente necessário reduzir os FP de 265 para **no máximo
131**, isto é, remover pelo menos 134 FP *sem perder nenhum TP*.
Isso não é uma sugestão de threshold; o filtro deve ser testado em
outras amostras DEVELOPMENT sem reutilizar o GOLD deste clipe.

### Próximo diagnóstico read-only: onde estão os 229 FP adicionais?

O script `scripts/diagnose-dense-tiles-added-candidates-offline.py`
usa os mesmos arquivos do A/B e valida novamente hashes, JPEGs físicos,
review humano, sidecar e preservação do baseline. Ele identifica quais
predições **acrescentadas pelos tiles** foram pareadas ao GOLD e quais
não foram, mede a proximidade geométrica com GOLD/baseline e apresenta
a distribuição de scores e posições em uma malha 3×3.

Os grupos `OVERLAPS_GOLD_BUT_MATCHED_ELSEWHERE`,
`NEAR_EXISTING_BASELINE_BOX`,
`NEAR_GOLD_BELOW_MATCH_THRESHOLD` e
`LOW_OVERLAP_WITH_ALL_GOLD_BOXES` são apenas **categorias
geométricas descritivas**. Não concluem se a pessoa é árbitro,
treinador, atleta, público ou se está dentro do campo. Não executam
filtros, nem buscam o melhor limiar com o GOLD do CLIP024.

Execute em PowerShell, depois de atualizar a branch experimental:

```powershell
$ErrorActionPreference = "Stop"
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$lab = "$env:USERPROFILE\Downloads\football-ai-lab-20261102"
$py = Join-Path $lab "football-tracking\.venv\Scripts\python.exe"
$manifest = Join-Path $clip "dense\dense-manifest.json"
$gold = Join-Path $clip "coach-gold-temporal-manual-002.json"
$baseline = Join-Path $clip "rfdetr-native-detections-001.json"
$dir = Join-Path $clip "dense-tiles-pilot-001"
$tiled = Join-Path $dir "rfdetr-dense-tiled-detections.json"
$baseReport = Join-Path $clip "benchmark-temporal-manual-002\rfdetr-visual.json"
$tileReport = Join-Path $dir "rfdetr-dense-tiled-benchmark.json"
$review = Join-Path $env:USERPROFILE "Downloads\vqc-clip024-manual-error-review-80-reviewed.json"
$tileMetrics = Join-Path $dir "rfdetr-dense-tiled-metrics.json"
$out = Join-Path $dir "rfdetr-added-candidates-diagnostic-001.json"

Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -gt 0) { throw "Worktree possui alteracoes; nao sincronizar" }
if ((git branch --show-current) -ne "experiment/roboflow-player-perception") { throw "Branch incorreta" }
git pull --ff-only
if($LASTEXITCODE -ne 0){throw "Falha no Git"}
foreach($p in @($py,$manifest,$gold,$baseline,$tiled,$baseReport,$tileReport,$review,$tileMetrics)) {
  if(-not(Test-Path -LiteralPath $p -PathType Leaf)){throw "Ausente: $p"}
}
if(Test-Path -LiteralPath $out){throw "Nao sobrescrever: $out"}

& $py scripts/diagnose-dense-tiles-added-candidates-offline.py `
 --manifest $manifest --gold $gold --baseline $baseline --tiled $tiled `
 --baseline-report $baseReport --tiled-report $tileReport `
 --review $review --tile-metrics $tileMetrics --out $out `
 --development-confirmed
if($LASTEXITCODE -ne 0){throw "Diagnostico bloqueado; preservar fontes"}

$d = Get-Content -LiteralPath $out -Raw | ConvertFrom-Json
[pscustomobject]@{
  NewCandidates=$d.newCandidates
  MatchedNew=$d.matchedNewCandidates
  UnmatchedNew=$d.unmatchedNewCandidates
  UnmatchedBaseline=$d.unmatchedBaselineCandidatesAfterFusion
} | Format-List
$d.geometricBucketsNewUnmatched | Format-List
$d.scoreBandsNewUnmatched | Format-List
```

Para auditoria visual use também a ferramenta do `7.4.4` com o
benchmark e detecções tiled, mas seu HTML contém JPEGs e deve
permanecer privado. Não faça commit de resultados reais.

### Critérios para seguir além do CLIP024

A sequência mais segura é analisar as 229 predições adicionais,
revisar as classes não participantes e as caixas duplicadas,
**pré-registrar** um método de seleção de candidatos separado
do GOLD, e repetir em outros clipes DEVELOPMENT não utilizados
para escolher o método. ROI de campo deve ser conservadora e
permitir jogadores nas sidelines; árbitros no campo não podem ser
eliminados por localização, e variações de câmera não devem
reutilizar uma máscara fixa.


## Auditoria visual de origem e grupo geométrico dos novos candidatos

Após a execução real no CLIP024, o diagnóstico encontrou:
- 272 candidatos adicionados: 43 pareados ao GOLD e 229 não pareados;
- dos 229 não pareados, 224 com baixo overlap a todas as caixas GOLD,
  3 próximos do baseline e 2 sobrepostos ao GOLD mas pareados em outra caixa;
- score dos 229: 52 no intervalo [0.35,0.40), 61 [0.40,0.50),
  87 [0.50,0.65) e 29 >=0.65;
- os cinco frames têm entre 43 e 49 novos FP geométricos por frame.

O domínio **não** atribui automaticamente papéis como juiz, jogador,
sideline ou público a esses 224 FPs; baixa sobreposição com o GOLD
não significa automaticamente que a pessoa está fora de campo. A
classificação requer o olho do coach. A nova opção
\`--tiled-baseline\` + \`--added-diagnostic\` do auditor offline
reproduz exatamente as detecções e as métricas já verificadas,
com os FP originais identificados como \`BASELINE\` (cinza)
e as novas caixas dos tiles como \`NEW_TILE\` (vermelho).
A visualização pode filtrar \`Origem do FP\` e \`Grupo geométrico\`,
sem alterar score, caixas, IDs, GOLD ou benchmark. O auditor confere
o SHA-256 de cada input e a paridade exata dos IDs FP/TP e contagens
por frame com o relatório de diagnóstico 001. A exportação humana
mantém os campos \`sourceGroup\` e \`geometryCategory\`, e continua
contendo também itens não revisados, para auditoria.

Execute somente em pasta privada, sem publicar o HTML (ele contém os
cinco JPEGs físicos embutidos). Use novo nome, não sobrescreva
qualquer relatório antigo.

\`\`\`powershell
$ErrorActionPreference = "Stop"
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
$dir = Join-Path $clip "dense-tiles-pilot-001"
$manifest = Join-Path $clip "dense\dense-manifest.json"
$gold = Join-Path $clip "coach-gold-temporal-manual-002.json"
$baseline = Join-Path $clip "rfdetr-native-detections-001.json"
$tiled = Join-Path $dir "rfdetr-dense-tiled-detections.json"
$benchmark = Join-Path $dir "rfdetr-dense-tiled-benchmark.json"
$diagnostic = Join-Path $dir "rfdetr-added-candidates-diagnostic-001.json"
$html = Join-Path $clip "audit-rfdetr-tiles-source-005.html"
$summary = Join-Path $clip "audit-rfdetr-tiles-source-005.json"
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -ne 0) { throw "Alteracoes locais presentes." }
if ((git branch --show-current) -ne "experiment/roboflow-player-perception") {
  throw "Branch experimental incorreta."
}
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw "Falha no Git." }
foreach($file in @($py,$manifest,$gold,$baseline,$tiled,$benchmark,$diagnostic)){
  if(-not(Test-Path -LiteralPath $file -PathType Leaf)){throw "Falta arquivo: $file"}
}
foreach($file in @($html,$summary)){
  if(Test-Path -LiteralPath $file){throw "Nao sobrescrever: $file"}
}
& $py scripts/audit-player-detection-errors-offline.py \`
  --manifest $manifest --gold $gold --detections $tiled \`
  --benchmark $benchmark --tiled-baseline $baseline \`
  --added-diagnostic $diagnostic --out-html $html \`
  --out-summary $summary --development-confirmed
if($LASTEXITCODE -ne 0){throw "Auditoria visual bloqueada"}
Start-Process -FilePath $html
\`\`\`

Inicie por **Somente novos dos tiles** + **Baixa sobreposição GOLD**;
a interface exibirá no máximo os erros desse grupo por frame.
Faça alguns checks por papel observado (árbitro dentro, árbitro fora,
não participante, objeto, possível atleta com caixa imprecisa), use
zoom e exporte um novo JSON da revisão se quiser registrar observações.
Não é necessário revisar as 229 caixas para iniciar a análise:
amostragem descritiva distribuída por frame e local é aceitável,
mas não representa rótulos exaustivos.

**Próximo experimento somente após inspeção visual:** definir uma
hipótese de filtro/seleção sem acessar o GOLD de teste e validá-la em
clipes DEVELOPMENT independentes, preservando os 43 matches de tiles
como alvo; não otimizar parâmetros no CLIP024, não abrir HOLDOUT.


## 7.4.5.2 — Leitura visual da sideline: legibilidade e sobreposição

O treinador observou no frame 0 do CLIP024 uma grande concentração de
caixas sobre pessoas nas duas sidelines. As etiquetas repetidas como
`TILE FP 0.58` **não eram IDs duplicados**: exibiam somente o tipo FP
(sem pareamento ao GOLD), a origem tile e o score arredondado.
Um mesmo texto na imagem pode representar múltiplos `detectionId`
distintos. Caixas diferentes podem, porém, cobrir a mesma pessoa:
IoU >= 0.55 na fusão original não remove todos os deslocamentos
ou variações de tamanho.

**Atualização exclusiva da auditoria offline (sem inferência nova):**
- texto sobre as caixas desligado por padrão para o diagnóstico de tiles,
  removendo a sobreposição de etiquetas na sideline;
- seletor opcional `Código único (#) + score`, com `FP#001`,
  `FP#002` etc., distintos dentro do frame;
- identificação completa de `detectionId` e score na coluna lateral;
- botão `Ampliar e destacar` para encontrar a caixa selecionada no frame;
- aviso `Possível sobreposição de caixas` com IDs vizinhos quando há
  IoU >= 0.20 ou a menor caixa fica >= 65% coberta. Esses critérios
  são **só para diagnosticar**, não para declarar que duas pessoas
  diferentes são a mesma nem para excluir caixas;
- revisão humana ainda pode usar `DUPLICATE_DETECTION` quando o
  treinador confirmar que duas caixas cobrem a mesma pessoa.

**Os 43 novos TP recuperados permanecem intactos.** Não foi alterado
o detector, a fusão, o GOLD, o score nem o resultado do benchmark.

Como o HTML anterior é estático, regenere o novo `006`, mantendo todos
os arquivos anteriores. O comando usa os mesmos inputs 005 já validados:

```powershell
$ErrorActionPreference = "Stop"
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
$dir = Join-Path $clip "dense-tiles-pilot-001"
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -gt 0) { throw "Alteracoes locais: nao sincronizar" }
if ((git branch --show-current) -ne "experiment/roboflow-player-perception") {
    throw "Branch incorreta"
}
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw "git pull falhou" }

$manifest = Join-Path $clip "dense\dense-manifest.json"
$gold = Join-Path $clip "coach-gold-temporal-manual-002.json"
$baseline = Join-Path $clip "rfdetr-native-detections-001.json"
$tiled = Join-Path $dir "rfdetr-dense-tiled-detections.json"
$benchmark = Join-Path $dir "rfdetr-dense-tiled-benchmark.json"
$diagnostic = Join-Path $dir "rfdetr-added-candidates-diagnostic-001.json"
$html = Join-Path $clip "audit-rfdetr-tiles-source-006.html"
$summary = Join-Path $clip "audit-rfdetr-tiles-source-006.json"
foreach ($file in @($py,$manifest,$gold,$baseline,$tiled,$benchmark,$diagnostic)) {
  if (-not(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Ausente: $file" }
}
foreach ($file in @($html,$summary)) {
  if (Test-Path -LiteralPath $file) { throw "Nao sobrescrever: $file" }
}
& $py scripts/audit-player-detection-errors-offline.py `
  --manifest $manifest --gold $gold --detections $tiled `
  --benchmark $benchmark --tiled-baseline $baseline `
  --added-diagnostic $diagnostic --out-html $html `
  --out-summary $summary --development-confirmed
if ($LASTEXITCODE -ne 0) { throw "Auditoria bloqueada, nao modificar as fontes" }
Start-Process -FilePath $html
```

No novo HTML comece com **Sem rótulos** + **Somente novos dos tiles**.
Depois clique no item no painel lateral para ampliar/destacar.
Selecione `Código único (#) + score` somente quando precisar
comparar caixas. Se houver duas caixas sobre uma mesma pessoa,
registre como `DUPLICATE_DETECTION` apenas quando confirmado.

Próximo marco separado, ainda não implementado: estudar uma região
poligonal de campo assistida por treinador, com **margem** e
amostragem DEVELOPMENT independente. Ao contrário de descartar
simplesmente tudo nas sidelines, deve manter jogadores legítimos
além das linhas que ainda participam da imagem e árbitros em campo
devem ser tratados por papel, não posição.
