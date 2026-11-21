# VQC 7.4.6 — Field-Aware Player Selection

**Estado:** implementação isolada em branch experimental, sem deploy ou promoção tática. Benchmark real ainda depende de desenho humano e execução no CLIP024. Todos os dados reais permanecem fora do Git e o HOLDOUT não é acessado.

## Objetivo

O Dense Tiles recuperou 43/44 FN, mas criou 229 novos FP geométricos.
A captura do frame 0 mostra muitos candidatos nas sidelines, e a análise
revelou que 224 dos 229 FPs novos têm baixa sobreposição com o GOLD.
Isso NÃO prova que todos estão fora do campo; devemos medir.

O VQC 7.4.6 separa espacialmente todos os candidatos preservando suas
caixas e IDs. A demarcação manual do campo não classifica árbitros ou
jogadores por função, não treina trackers e não comprova identidade.

### Arquivos

- `scripts/vqc-field-aware-geometry-offline.py` — contrato de polígono
  e distância assinada em pixels, ponto de apoio na base da caixa;
- `scripts/annotate-field-polygon-offline.py` — HTML privado offline,
  zoom no cursor, pan, desenho e arrasto dos vértices e margem ajustável;
- `scripts/field-aware-selection-development-offline.py` —
  modo `propose` estritamente **sem GOLD** e modo `evaluate` separado;
- `tests/test_offline_field_aware_746.py` e
  `tests/vqc-field-polygon-ui.test.ts` — cenários sintéticos.

### Contratos

- `VQC-7.4.6-MANUAL-FIELD-POLYGON-01` — câmera estática confirmada,
  4–16 vértices normalizados, ponto de referência frame 0, dimensões
  e SHA-256 do manifesto/frame/vídeo, margem de 0–120 px;
- `VQC-7.4.6-FIELD-ZONE-SIDECAR-01` — cada caixa original classificada
  como `INSIDE_FIELD`, `BOUNDARY_REVIEW` ou
  `OUTSIDE_FIELD_CANDIDATE`. Nenhuma caixa é apagada;
- `VQC-7.4.6-FIELD-ZONE-PAIRED-EVALUATION-01` — avalia somente
  **hipoteticamente** manter inside + boundary, confronta o GOLD
  depois de congelar a proposta, lista nominalmente TP perdidos.

**Atenção:** se a câmera PAN/ZOOM/CUT, não reutilize o único polígono;
esta versão exige confirmação de câmera estática em todos os frames.
Ao desenhar, inclua as linhas externas de jogo/end zones visíveis,
não somente a formação central. A margem inicial é 24 px, uma hipótese
conservadora que não deve ser otimizada com base no GOLD do CLIP024.
Não remover candidatos para fins de tracking apenas por estarem fora:
pode ser preciso preservar trajetórias na borda, e árbitros dentro do
campo exigirão classificador de função separado.

## A. Criar o editor privado

```powershell
$ErrorActionPreference = "Stop"
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
$manifest = Join-Path $clip "dense\dense-manifest.json"
$editor = Join-Path $clip "field-aware-editor-746-001.html"

Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -gt 0){throw "Alteracoes locais, nao sincronizar"}
if ((git branch --show-current) -ne "experiment/roboflow-player-perception"){
 throw "Branch incorreta"
}
git pull --ff-only
if($LASTEXITCODE -ne 0){throw "Falha Git"}
if(Test-Path -LiteralPath $editor){throw "Nao sobrescrever editor anterior"}
& $py scripts/annotate-field-polygon-offline.py `
 --manifest $manifest --out-html $editor `
 --static-camera-confirmed --development-confirmed
if($LASTEXITCODE -ne 0){throw "Editor bloqueado"}
Start-Process -FilePath $editor
```

No navegador, selecione **Desenhar**, clique ao redor do campo
(quadrilátero ou até 16 vértices), ajuste posições arrastando círculos,
use zoom para precisão, e clique **Exportar polígono JSON** após
confirmar câmera estática. O download será semelhante a
`Downloads\vqc-clip024-field-polygon-manual-001.json`.
Se o navegador acrescentar `(1)`, ajuste o caminho no comando.

O HTML contém um JPEG privado incorporado; não compartilhar. O JSON
contém só polígono/linhagem, sem imagem ou GOLD.

## B. Congelar a classificação espacial, SEM GOLD

```powershell
$ErrorActionPreference = "Stop"
$dir = Join-Path $clip "dense-tiles-pilot-001"
$polygon = Join-Path $env:USERPROFILE "Downloads\vqc-clip024-field-polygon-manual-001.json"
$baseline = Join-Path $clip "rfdetr-native-detections-001.json"
$tiled = Join-Path $dir "rfdetr-dense-tiled-detections.json"
$proposal = Join-Path $dir "field-zone-proposal-746-001.json"
foreach($f in @($py,$manifest,$polygon,$baseline,$tiled)){
 if(-not(Test-Path -LiteralPath $f -PathType Leaf)){throw "Ausente: $f"}
}
if(Test-Path -LiteralPath $proposal){throw "Proposta ja existe"}
& $py scripts/field-aware-selection-development-offline.py propose `
 --manifest $manifest --polygon $polygon `
 --baseline $baseline --tiled $tiled --out $proposal `
 --development-confirmed
if($LASTEXITCODE -ne 0){throw "Proposta bloqueada"}
$p = Get-Content -LiteralPath $proposal -Raw | ConvertFrom-Json
$p.counts | Format-List
```

Esta fase não lê qualquer GOLD, benchmark nem revisão humana;
ela produz uma classificação de zona para **todas** as 374 caixas,
inclusive as 102 originais. Preserva ID, localização, score e SHA.

## C. Medir efeito da proposta com GOLD, depois de congelar

```powershell
$ErrorActionPreference = "Stop"
$gold = Join-Path $clip "coach-gold-temporal-manual-002.json"
$baseBench = Join-Path $clip "benchmark-temporal-manual-002\rfdetr-visual.json"
$tileBench = Join-Path $dir "rfdetr-dense-tiled-benchmark.json"
$evaluation = Join-Path $dir "field-zone-evaluation-746-001.json"
foreach($f in @($gold,$baseBench,$tileBench,$proposal)){
 if(-not(Test-Path -LiteralPath $f -PathType Leaf)){throw "Ausente: $f"}
}
if(Test-Path -LiteralPath $evaluation){throw "Relatorio ja existe"}
& $py scripts/field-aware-selection-development-offline.py evaluate `
 --manifest $manifest --polygon $polygon `
 --baseline $baseline --tiled $tiled --proposal $proposal `
 --gold $gold --baseline-benchmark $baseBench `
 --tiled-benchmark $tileBench --out $evaluation `
 --development-confirmed
if($LASTEXITCODE -ne 0){throw "Comparacao bloqueada"}
$r = Get-Content -LiteralPath $evaluation -Raw | ConvertFrom-Json
@(
 [pscustomobject]@{Metodo="Original";TP=$r.metrics.baseline.tp;FP=$r.metrics.baseline.fp;FN=$r.metrics.baseline.fn;F1=$r.metrics.baseline.f1},
 [pscustomobject]@{Metodo="Dense tiles";TP=$r.metrics.tiled.tp;FP=$r.metrics.tiled.fp;FN=$r.metrics.tiled.fn;F1=$r.metrics.tiled.f1},
 [pscustomobject]@{Metodo="Area de jogo (simulacao)";TP=$r.metrics.hypothetical.tp;FP=$r.metrics.hypothetical.fp;FN=$r.metrics.hypothetical.fn;F1=$r.metrics.hypothetical.f1}
) | Format-Table -AutoSize
Write-Host "Golds perdidos: $(@($r.goldMatchesLostVsTiled).Count)"
$r.goldMatchesLostVsTiled | Format-Table -AutoSize
```

Se qualquer TP anterior for perdido, revisar separadamente o caso
no vídeo e manter a seleção fora do tracker. Mesmo que o F1 aumente,
este **é o mesmo CLIP024 que motivou o método**, sem generalização
confirmada. Repetir em novos clipes DEVELOPMENT independentes,
com variações de câmera, antes de adotar no produto. HOLDOUT selado.
