# VQC 7.4.1 — Roboflow Sports / Player Perception Pilot (offline)

**Estado:** IMPLEMENTADO EM BRANCH EXPERIMENTAL. **NÃO HOMOLOGADO.**
**Branch:** `experiment/roboflow-player-perception`
**Base:** `feat/live-formation-tendency`

## Objetivo

Medir, em MATERIAL DE DESENVOLVIMENTO autorizado, se uma associação temporal
baseada em `trackers.ByteTrackTracker` preserva melhor os tracklets de jogadores
do que a associação conservadora do VQC. Ambos recebem **as mesmas detecções**
e o **mesmo conjunto de frames**; o comparador consulta o GOLD humano somente
depois que o ByteTrack produziu seu resultado cego.

Este piloto **não** instala Roboflow Sports, não substitui o detector, não
introduz modelo de detecção de soccer em filmagens de futebol americano, não
treina SigLIP e não publica rastreamento no aplicativo. São etapas futuras,
dependentes de benchmark e direitos de uso.

## Arquivos introduzidos

- `scripts/experiment-bytetrack-player-perception-offline.py`: replay cego de
  detecções já geradas com o contrato `VQC-7.3.2-PLAYER-DETECTIONS-01`.
  Valida SHA-256 dos JPEGs, run/evidence/frame, referências, bounding boxes
  normalizadas e cobertura completa. Exige confirmação explícita de DEVELOPMENT.
- `scripts/benchmark-bytetrack-associations-offline.ts`: avaliação posterior,
  separada, usando `CoachDevelopmentGoldSchema` e `matchBoxes` existentes.
  Relata pares consecutivos comparáveis, switches, abstenções e cobertura.
- `tests/test_offline_bytetrack_perception_pilot.py`: regressão sintética
  para entradas adulteradas, HOLDOUT, identidade ambígua e isolamento.
- `tests/vqc-bytetrack-paired-association.test.ts`: comparação sintética sem
  qualquer modelo ou chamada de nuvem.
- `scripts/run-bytetrack-development-pilot.ps1`: prepara o A/B em diretório
  privado NEW, preflight padrão e execução opcional, sem deploy/serviços pagos.
- `.github/workflows/vqc-7-4-1-bytetrack-offline.yml`: executa
  `trackers==2.7.0` com `supervision==0.31.3` em dados sintéticos
  para verificar a API mantida e os contratos do comparador.

## Pré-condições (obrigatórias)

1. Confirme que o arquivo de vídeo e o GOLD pertencem a DEVELOPMENT, com
   direitos de uso documentados. **Não use HOLDOUT** (nem documentos derivados).
2. Mantenha vídeo, JPEGs, GOLD, detections, modelos e resultados em pasta privada
   **fora** de `C:\Users\hygor\Downloads\vqc` e fora de qualquer git.
3. Use extração densa PRE-SNAP já existente, com T=0 confirmado pelo coach.
   Não altere parâmetros com base em métricas do HOLDOUT.
4. Utilize detecções **já existentes** de HOG, YOLOX ou RF-DETR; a qualidade do
   detector limita o tracking. Não baixe pesos nem modelos automaticamente.
5. Use um Python 3.11 dedicado e dependências revisadas manualmente:
   `numpy`, `supervision` e `trackers` (ByteTrack). A partir de
   `supervision==0.31.0`, `sv.ByteTrack` foi removido; use o
   `ByteTrackTracker` do pacote `trackers`, método `update()`.
   A matriz de referência sintética do CI utiliza `trackers==2.7.0`
   e `supervision==0.31.3`. Revise licenças e dependências; registre
   versões de pacotes e hashes no relatório local.
   Nenhuma dependência Python nova entra no runtime Node/Cloud Run.

## Executor PowerShell simplificado (novo)

Para minimizar erros operacionais, use preferencialmente
`scripts/run-bytetrack-development-pilot.ps1`. Ele realiza preflight
sem escrita por padrão e só executa com `-Execute` e
`-DevelopmentConfirmed`. O launcher verifica que os caminhos estão fora do
repositório, não sobrescreve pastas nem saídas e encerra em qualquer erro.
Mantenha `node_modules` e as bibliotecas Python instaladas localmente,
com versões revisadas, antes de usar.

```powershell
Set-Location 'C:\Users\hygor\Downloads\vqc'
git fetch origin
# Worktree independente: não toca na branch de trabalho do Codex.
git worktree add --detach '..\vqc-roboflow-bytetrack' 'origin/experiment/roboflow-player-perception'
Set-Location '..\vqc-roboflow-bytetrack'
npm ci

$case = 'D:\VQC-PRIVATE\development\snap-001'
$params = @{
  Manifest = (Join-Path $case 'dense-manifest.json')
  Detections = (Join-Path $case 'detections.json')
  OutputDir = (Join-Path $case 'bytetrack-comparison-01')
  DevelopmentConfirmed = $true
}
# Preflight sem escrita:
.\scripts\run-bytetrack-development-pilot.ps1 @params

# Só após confirmar GOLD, direitos de uso e ambiente Python:
.\scripts\run-bytetrack-development-pilot.ps1 @params `
  -Gold (Join-Path $case 'coach-gold.json') -Execute
```

`D:\VQC-PRIVATE\development\snap-001` é **apenas um exemplo**;
Se o worktree `..\vqc-roboflow-bytetrack` já existir, não execute
`git worktree add` novamente; apenas sincronize-o de forma controlada.
Não execute `git switch` nem `git reset` sobre o VQC principal;
substitua pelo local privado de DEVELOPMENT previamente verificado. A
primeira passagem não cria o diretório indicado em `OutputDir`. A
segunda exige um nome de diretório inexistente e gera os arquivos
`baseline-associations.json`, `bytetrack-associations.json` e
`paired-coach-gold-report.json`. Em caso de falha, os arquivos parciais
não são apagados automaticamente.

**Limite operacional:** este fluxo não acessa a máquina Windows nem
descobre arquivos por si só. O script deverá ser executado no ambiente
local com os dados privados aprovados. A comparação humana de precisão
não ocorre no CI.

## Comandos no PowerShell (somente ambiente LOCAL)

Após sincronizar a branch experimental e instalar dependências do repositório:

```powershell
$root = 'C:\Users\hygor\Downloads\vqc-roboflow-bytetrack'
Set-Location $root
# Worktree já criada no exemplo acima, sem alterar o VQC principal.
npm ci

# Use o Python do venv local isolado previamente revisado.
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"

# Testes sintéticos; estes não requerem vídeos reais ou pesos.
& $py -m unittest discover -s tests -p 'test_offline_bytetrack_perception_pilot.py' -v
npm run lint
npm test

# Valores a ajustar APENAS para arquivos locais de DEVELOPMENT.
$private = 'D:\VQC-PRIVATE\development\snap-001'
$manifest = Join-Path $private 'dense-manifest.json'
$detections = Join-Path $private 'detections.json'
$gold = Join-Path $private 'coach-gold.json'
$baseline = Join-Path $private 'association-baseline.json'
$challenger = Join-Path $private 'association-bytetrack.json'
$paired = Join-Path $private 'association-paired-report.json'

# 1. Conferir integridade antes de qualquer replay (sem importar ByteTrack).
& $py scripts/experiment-bytetrack-player-perception-offline.py `
  --manifest $manifest --detections $detections --out $challenger `
  --development-confirmed --preflight-only

# 2. Baseline existente. Novo arquivo fora do git.
npm run tracks:offline -- $manifest $detections $baseline

# 3. ByteTrack. Não escreve no aplicativo.
& $py scripts/experiment-bytetrack-player-perception-offline.py `
  --manifest $manifest --detections $detections --out $challenger `
  --development-confirmed

# 4. Comparação cega A/B. Este é o primeiro passo que pode ler GOLD.
node .\node_modules\tsx\dist\cli.mjs `
  scripts/benchmark-bytetrack-associations-offline.ts `
  $manifest $gold $detections $challenger $paired
```

**Não execute o passo 3 antes de confirmar que `supervision` e `trackers`
estão instalados em ambiente isolado e suas licenças foram revisadas.**
O runner usa `ByteTrackTracker.update()`, não `sv.ByteTrack` da versão
antiga do Roboflow Sports. Os scripts não
fazem download, instalação ou alteração em nuvem. O `npm ci` acima apenas
sincroniza dependências Node locais existentes e pode exigir rede.

Os comandos de detecção de HOG/YOLOX/RF-DETR e a comparação pareada de detecção
permanecem documentados em `.agents/skills/vqc-visual-benchmark/SKILL.md`.

## 7.4.2 — detector nativo RF-DETR Small (.pth) já presente no Windows

O laboratório anterior utilizou RF-DETR 1.10.1 e um checkpoint local
`rf-detr-small.pth` (~368 MB), enquanto o backend `rfdetr` existente
no VQC espera **outro formato** (Hugging Face Transformers, safetensors).
Não renomeie nem tente converter .pth em .safetensors por extensão.

A integração nova é `scripts/experiment-rfdetr-native-pth-development-offline.py`.
Ela lê o JPEG original, valida SHA/linhagem, carrega a biblioteca **nativa**
`rfdetr==1.10.1` com `RFDETRSmall(pretrain_weights=<caminho completo .pth>)`
e grava o contrato VQC de detecções (NOVO JSON privado). O mapeamento
`person` é lido da tabela de classes efetivamente instalada, não suposto
como índice 0 ou 1. Sem ajustes por GOLD, sem NMS oculto, limiar de score
congelado em 0,35, limite de 80 candidatos com rejeição de overflow.

As importações e a inferência ficam fora do CI: os testes de CI são sintéticos.
O carregamento de .pth pode executar desserialização PyTorch; **confirme
proveniência do checkpoint** antes de permitir. O comando real exige a
flag `--trusted-checkpoint-confirmed`, SHA-256 esperado e confirmação
explícita DEVELOPMENT. A rotina bloqueia conexões via socket e configura
modo offline para impedir downloads automáticos. Caso alguma dependência
precise de rede, a execução deve falhar. HOLDOUT continua inacessível.

### Execução local separada — validar primeiro, sem inferência

```powershell
$root = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$base = "$env:USERPROFILE\Downloads\Drone Off x Loco"
$lab  = "$env:USERPROFILE\Downloads\football-ai-lab-20261102"
$model = Join-Path $lab "caches\rfdetr\rf-detr-small.pth"
$manifest = Join-Path $base "frames-dev-001\dense-manifest.json"

Set-Location -LiteralPath $root
if ((git status --porcelain).Count -ne 0) {
  throw "Worktree com alteracoes locais; nao sincronizar automaticamente"
}
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw "Falha ao sincronizar branch experimental" }

# Identifique o python do laboratorio, sem instalar em outro venv:
$candidates = @(
  "$lab\football-cv\.venv\Scripts\python.exe",
  "$lab\football-tracking\.venv\Scripts\python.exe",
  "$lab\gridiron-pre-snap\.venv\Scripts\python.exe",
  "$lab\.venv\Scripts\python.exe"
)
foreach ($candidate in $candidates) {
  if (Test-Path -LiteralPath $candidate) {
    & $candidate -c "from importlib.metadata import version; print('rfdetr:', version('rfdetr'))" 2>&1
    Write-Host "Python: $candidate"
  }
}
# Escolha apenas um ambiente que reporte rfdetr: 1.10.1
$py = "SUBSTITUA_PELO_PYTHON_R FDETR_1.10.1"
& $py scripts/experiment-rfdetr-native-pth-development-offline.py `
  --manifest $manifest --model $model --development-confirmed --preflight-only
```

A variável `$py` precisa apontar para o interpretador real que tem
`rfdetr==1.10.1` instalado. O comando de preflight não gera novo arquivo
nem carrega o checkpoint. Antes de executar o modelo, compare SHA-256
dos dois `.pth` existentes com `Get-FileHash` e confirme proveniência.

### Execução da inferência (somente após preflight e revisão)

```powershell
$expectedSha = (Get-FileHash -LiteralPath $model -Algorithm SHA256).Hash.ToLower()
$out = Join-Path $base "rfdetr-native-development-001.json"
if (Test-Path -LiteralPath $out) { throw "Saida existente: nao sobrescrever" }
& $py scripts/experiment-rfdetr-native-pth-development-offline.py `
  --manifest $manifest --model $model --out $out `
  --expected-model-sha256 $expectedSha `
  --development-confirmed --trusted-checkpoint-confirmed
if ($LASTEXITCODE -ne 0) { throw "Inferencia bloqueada; nenhuma aprovacao presumida" }
npm run detections:review -- $manifest $out
# Somente depois: benchmark visual separado contra GOLD e A/B ByteTrack.
```

Os dados do experimento anterior `Wide - Clip 008.mp4` apresentam SHA
diferente do vídeo do `SNAP-DEV-001`. Reutilize **somente os pesos do
detector**, nunca as detecções/IDs daquele vídeo como se fossem GOLD do
novo clip. O novo resultado segue `UNVERIFIED`, sem promoção de motion.

## 7.4.1-D1 — diagnóstico de confidências (CLIP024, somente DEVELOPMENT)

O piloto RF-DETR Small 1.10.1, em `CLIP024`, gerou 102 candidatos
em cinco frames. O ByteTrack com `high_conf_det_threshold=0.60`
teve 8 pontos confirmados e 2 pares consecutivos comparáveis; o associador
VQC conservador gerou 102 pontos vinculados e 36 pares comparáveis.
A diferença não é evidência de maior precisão de identidade.

Auditoria de scores: 92 dos 102 candidatos têm `0.35 <= score < 0.60`;
apenas 10 têm `score >= 0.60` (dois por frame). Pelo algoritmo
`ByteTrackTracker.update()`, o grupo abaixo de 0.60 pode recuperar
tracks existentes, **mas não iniciar novos**. Os dois high-score iniciais
não possuem ID confirmado no frame de criação; são retornados com `-1`.
Isso explica a concentração de dois pontos por frame nos quatro quadros
seguintes, sem afirmar que esses objetos sejam atletas.

A análise exploratória já aprovada na branch permite
`--diagnostic-high-conf-040`, mantendo intacto o braço original
`0.60`. Os demais parâmetros não mudam: `track_activation_threshold=0.25`,
`minimum_iou_threshold=0.10`, `minimum_consecutive_frames=1`
e o matching conservador IoU >= 0.50. O relatório passa a incluir
`algorithm.experimentArm` e `confidenceGateDiagnostics.perFrame`,
sem alterar o contrato nem aprovar movimento/identidade. O valor 0.40
é somente hipótese de diagnóstico definida pela distribuição do detector,
**não** escolha ótima baseada no GOLD ou candidata automática para produção.

### Comandos PowerShell — executar novo braço e benchmark isolados

```powershell
$ErrorActionPreference = 'Stop'
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\Downloads\vqc-bytetrack-venv\Scripts\python.exe"
$manifest = Join-Path $clip 'dense\dense-manifest.json'
$gold = Join-Path $clip 'coach-gold.json'
$detections = Join-Path $clip 'rfdetr-native-detections-001.json'
$dir = Join-Path $clip 'bytetrack-threshold-diagnostic-040'
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -ne 0) {
    throw 'Worktree com modificacoes: pare para preservar seu trabalho.'
}
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw 'Falha ao sincronizar branch.' }
if (Test-Path -LiteralPath $dir) {
    throw 'Destino ja existe; resultados anteriores nao serao sobrescritos.'
}
$null = New-Item -ItemType Directory -Path $dir
$challenger = Join-Path $dir 'bytetrack-040-associations.json'
$paired = Join-Path $dir 'paired-040-coach-gold.json'

& $py 'scripts/experiment-bytetrack-player-perception-offline.py' `
    --manifest $manifest --detections $detections --out $challenger `
    --development-confirmed --diagnostic-high-conf-040
if ($LASTEXITCODE -ne 0) { throw 'Falha no replay de score 0.40.' }

& node 'node_modules/tsx/dist/cli.mjs' `
    'scripts/benchmark-bytetrack-associations-offline.ts' `
    $manifest $gold $detections $challenger $paired
if ($LASTEXITCODE -ne 0) { throw 'Benchmark comparativo bloqueado.' }

$c = Get-Content -LiteralPath $challenger -Raw | ConvertFrom-Json
$r = Get-Content -LiteralPath $paired -Raw | ConvertFrom-Json
[pscustomobject]@{
    Arm = $c.algorithm.experimentArm
    Gate = $c.algorithm.highConfDetThreshold
    HighScoreCandidates = $c.confidenceGateDiagnostics.totalHighScoreCandidates
    LowScoreCandidates = $c.confidenceGateDiagnostics.totalLowScoreCandidates
    UnconfirmedOutputs = $c.confidenceGateDiagnostics.totalUnconfirmedTrackerOutputs
    LinkedPoints = $r.challenger.linkedDetectionPoints
    ComparablePairs = $r.challenger.comparablePairs
    UnmatchedOpportunities = $r.challenger.unmatchedOpportunities
    Switches = $r.challenger.switches
} | Format-List
$c.confidenceGateDiagnostics.perFrame | Format-Table -AutoSize
```

Critério de leitura: se a cobertura melhorar, **apenas o gargalo de
ativação de track foi demonstrado**, não uma melhoria de identidade,
tática ou detecção. O GOLD de CLIP024 possui 22 caixas MANUAL no frame
zero e 88 COPIED_VERIFIED nos quatro seguintes; continuam necessárias
anotações temporais independentes e novos DEVELOPMENT de outras câmeras
antes de qualquer decisão sobre parâmetros. Não comparar o diagnóstico
com HOLDOUT e não retroeditar o benchmark original.

## Anotação GOLD temporal — zoom de precisão na imagem (CLIP024)

O anotador privado `scripts/annotate-players-offline.py` suporta zoom da
roda do mouse sob o cursor (100%–1200%), botões +/− e enquadramento 100%.
O botão **Mover imagem** ativa pan; Espaço+arrastar ou botão do meio são
alternativas sem trocar ferramenta. Em dispositivos touch, dois dedos
fazem pinch-zoom; selecione Mover imagem para deslocar com um dedo.
A navegação entre frames do mesmo tamanho mantém o enquadramento.

As caixas são desenhadas com a ferramenta **Desenhar caixa** e convertidas
para coordenadas do JPEG original antes de serem armazenadas. O zoom é
somente visual: **não altera o JPEG, não cria pixels/detalhes novos, não
altera GOLD, vídeos ou contratos**. O editor novo começa sem anotações;
para referência temporal independente, desenhe novamente as caixas dos
cinco frames, sem "Replicar caixas". O GOLD anterior não é sobrescrito.

```powershell
$ErrorActionPreference='Stop'
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
$manifest = Join-Path $clip 'dense\dense-manifest.json'
$newGold = Join-Path $clip 'coach-gold-temporal-manual-001.json'
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -gt 0) {
  throw 'Mudancas locais presentes; sincronizacao cancelada.'
}
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw 'Falha de sincronizacao Git' }
if (Test-Path -LiteralPath $newGold) {
  throw 'GOLD de destino ja existe; escolha um novo nome sem sobrescrever.'
}
& $py scripts/annotate-players-offline.py --manifest $manifest --out $newGold
if ($LASTEXITCODE -ne 0) { throw 'Annotator failed' }
```

Os testes sintéticos `tests/vqc-annotator-zoom-pan.test.ts` exercitam
transformações zoom/pan, desenho em coordenadas normalizadas, pinça,
mudança de frames, limites de imagem e cancelamento de gestos.
Eles não substituem um teste manual no navegador com filmagem autorizada.

## 7.4.2-R — revisar GOLD temporal copiado sem perder 22 caixas manuais

No CLIP024 foi identificada a seguinte situação: GOLD
`coach-gold-temporal-manual-001.json` com 5 frames revisados e 110 caixas,
mas **22 MANUAL** somente no frame 0 e **88 COPIED_VERIFIED** nos demais.
O comando do PowerShell exibiu erro de independência seguido de uma
mensagem PASS digitada à parte: o GOLD **não** passou o gate temporal.
Não use o arquivo 001 para certificar movimento, taxa de troca de IDs ou
selecionar limiares do ByteTrack.

Para preservar o trabalho humano já feito, o anotador local agora aceita
`--seed-gold`. Ele preserva as caixas MANUAL do frame 0, abre todas
as caixas copiadas como **pendências para redesenho** e oculta suas
geometrias no canvas para não ancorar o revisor. Um botão
**Redesenhar manualmente** remove cada cópia e preenche o ID apenas como
**sugestão**, sem confirmação automática da identidade. O revisor deve
verificar o atleta e desenhar uma NOVA caixa manual com zoom sobre a
imagem real do frame. Não é possível clicar em `Confirmar` com
cópias pendentes; a opção `Replicar caixas` fica desativada.
O backend bloqueia qualquer GOLD final contendo `COPIED_VERIFIED` e
rejeita alterações às caixas manuais originais. Todas as saídas são
novas e fora do Git; HOLDOUT e troca de manifesto são recusados.

### Comando PowerShell — revisão guiada, sem sobrescrever dados

```powershell
$ErrorActionPreference = 'Stop'
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
$manifest = Join-Path $clip 'dense\dense-manifest.json'
$seedGold = Join-Path $clip 'coach-gold-temporal-manual-001.json'
$outGold = Join-Path $clip 'coach-gold-temporal-manual-002.json'
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -ne 0) { throw 'Alteracoes locais: pare antes de sincronizar.' }
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw 'Falha ao atualizar a branch experimental' }
if (-not (Test-Path -LiteralPath $seedGold)) { throw 'GOLD origem ausente' }
if (Test-Path -LiteralPath $outGold) { throw 'Destino existe. Nao sobrescrever' }
& $py scripts/annotate-players-offline.py `
   --manifest $manifest --seed-gold $seedGold --out $outGold
```

Abra a interface local, mantenha o frame 0 manual, vá aos frames 1–4,
clique `Redesenhar manualmente` para cada cópia e desenhe a caixa
de novo com zoom. Ajuste/remova o ID sugerido caso a identidade não
seja visualmente certa. Confirme cada frame e salve com novo revisor.
A interface mantém o trabalho em memória até o salvamento final;
não feche a aba/navegador antes de salvar. Após salvar, inspecione
`Manual==Boxes`, `Copied==0` e a integridade de todos os JPEGs.
Só então repita benchmark RF-DETR e ByteTrack, sempre marcando os
resultados como DEVELOPMENT descritivo (cinco quadros não são
certificação de campo).

## 7.4.3 — Auditoria visual de erros de detecção (CLIP024)

Benchmark do GOLD 100% manual (5 frames; 110 caixas): RF-DETR Small 1.10.1
TP=66, FP=36, FN=44, precisão=64,71%, recall=60%, F1=62,26%.
Todos os FN têm `visibility=CLEAR` no GOLD; isso expressa **o rótulo do
revisor**, não a comprovação de ausência de oclusão em vídeo. Nenhuma
inferência nova ou melhoria no detector ocorreu ao trocar o GOLD.

`scripts/audit-player-detection-errors-offline.py` cria um **HTML único
privado e totalmente offline**, com os JPEGs **embutidos**, zoom no cursor,
pan, filtros de TP/FP/FN, foco por atleta e listagem dos IDs GOLD
não pareados mais frequentes. Verde=predição TP, azul tracejado=GOLD
pareado, vermelho=predição FP, amarelo=GOLD FN. **FP significa apenas
ausência de match geométrico ao IoU 0,50**, não classificação definitiva
como árbitro, reserva ou não jogador. O HTML é material privado e nunca
deve ser enviado ao Git ou publicado.

O auditor verifica todos os hashes dos JPEGs, o manifesto e o GOLD,
exige exclusivamente caixas MANUAL e confronta *SHA-256 de todos os
inputs* e totais TP/FP/FN com o benchmark visual já existente. A rotina
replica o pareamento de cardinalidade máxima do `visualBenchmark.ts`
(IoU>=0,5, desempate de adjacências por maior IoU/índice) e falha se
houver divergência; não recalibra scores, nem executa YOLO/RF-DETR,
nem modifica GOLD ou detecções. Output exclusivo fora do Git.

### PowerShell — gerar auditoria privada CLIP024

```powershell
$ErrorActionPreference='Stop'
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
$manifest = Join-Path $clip 'dense\dense-manifest.json'
$gold = Join-Path $clip 'coach-gold-temporal-manual-002.json'
$detections = Join-Path $clip 'rfdetr-native-detections-001.json'
$benchmark = Join-Path $clip 'benchmark-temporal-manual-002\rfdetr-visual.json'
$outHtml = Join-Path $clip 'audit-rfdetr-temporal-manual-001.html'
$outSummary = Join-Path $clip 'audit-rfdetr-temporal-manual-001.json'
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -gt 0) { throw 'Alteracoes locais: nao sincronizar.' }
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw 'Falha ao atualizar branch experimental' }
foreach($file in @($manifest,$gold,$detections,$benchmark)){
 if(-not(Test-Path -LiteralPath $file -PathType Leaf)){throw "Arquivo ausente: $file"}
}
foreach($file in @($outHtml,$outSummary)){
 if(Test-Path -LiteralPath $file){throw "Resultado existente: $file"}
}
& $py scripts/audit-player-detection-errors-offline.py `
  --manifest $manifest --gold $gold --detections $detections `
  --benchmark $benchmark --out-html $outHtml --out-summary $outSummary `
  --development-confirmed
if($LASTEXITCODE -ne 0){throw 'Auditoria bloqueada. Preservar arquivos originais.'}
Start-Process -FilePath $outHtml
```

O HTML foi projetado para ser aberto diretamente em navegador desktop,
sem servidor, conta, API, transferências de rede ou imports de libs.
Não salvar capturas em local público. Rotule manualmente os padrões
de erros (pequeno corpo, linha de scrimmage, fora do campo, crowding,
confiança baixa, localização imprecisa); somente depois defina
**novo** experimento de detecção com amostras DEVELOPMENT independentes.
O relatório HTML e seu JSON são resultados descritivos; nunca
aprovam identidade, motion ou tática automaticamente.

## 7.4.3-FP — triagem manual de árbitros e pessoas na sideline

Captura inspecionada do CLIP024 (frame 0): entre os oito falsos
positivos geométricos detectados ao IoU >=0,50, existem caixas sobre
pessoas das sidelines e árbitros fora do campo. O usuário confirmou que
as detecções FP com scores 0,37 e 0,35 no recorte são árbitros
fora das linhas laterais. Os scores não identificam sua função. Isso é esperado
para RF-DETR Small classe COCO `person`: não existe classe automática
`ACTIVE_FOOTBALL_PLAYER` nem verificação de pertencimento aos 22.
Não é correto descartar todas as caixas FP, pois algumas podem ser
atletas com caixas geometricamente deslocadas.

A auditoria visual offline agora permite classificar cada FP, sem
alterar GOLD, detecções, scores, benchmark ou flags táticas:

- `REFEREE`: árbitro dentro do campo;
- `REFEREE_OUTSIDE_FIELD`: árbitro fora da linha lateral;
- `SIDELINE_NON_PARTICIPANT`: pessoa na sideline / fora da jogada;
- `POSSIBLE_PLAYER_BOX_MISMATCH`: jogador provável com bounding box
  incorreta; exige revisão, não exclusão automática;
- `OTHER_NON_PARTICIPANT`: outro não participante;
- `UNCERTAIN`: revisar;
- `UNREVIEWED`: nenhum rótulo humano atribuído.

Cada rótulo de FP é aplicado **manualmente** no navegador com a opção
**Classificação humana do FP**. O botão **Exportar triagem JSON** produz
um novo arquivo local (download por clique), contendo somente
`frameIndex`, `detectionId`, `modelScore`, categoria, papel humano
(`humanRole`), posição humana (`humanFieldLocation`) e hashes
exatos dos inputs/benchmark. **Nenhum JPEG é incluído no JSON de
triagem**. A edição é apenas em memória: salve/exporte antes de fechar.
O HTML original de auditoria não muda automaticamente com atualizações
no código; regenere-o com novos nomes de saída:

```powershell
$ErrorActionPreference='Stop'
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -gt 0){throw 'Worktree tem alteracoes'}
git pull --ff-only
if($LASTEXITCODE -ne 0){throw 'Falha Git'}

$manifest = Join-Path $clip 'dense\dense-manifest.json'
$gold = Join-Path $clip 'coach-gold-temporal-manual-002.json'
$detections = Join-Path $clip 'rfdetr-native-detections-001.json'
$benchmark = Join-Path $clip 'benchmark-temporal-manual-002\rfdetr-visual.json'
$html = Join-Path $clip 'audit-rfdetr-fp-role-review-003.html'
$summary = Join-Path $clip 'audit-rfdetr-fp-role-review-003.json'
foreach($path in @($html,$summary)){if(Test-Path -LiteralPath $path){throw "Nao sobrescrever: $path"}}

& $py scripts/audit-player-detection-errors-offline.py `
 --manifest $manifest --gold $gold --detections $detections `
 --benchmark $benchmark --out-html $html --out-summary $summary `
 --development-confirmed
if($LASTEXITCODE -ne 0){throw 'Auditoria nao gerada'}
Start-Process -FilePath $html
```

Para os dois árbitros fora de campo do recorte no frame 0,
selecione **Árbitro fora do campo (sideline)**. Identifique as caixas
pela posição na imagem ou `detectionId`, pois scores arredondados
podem se repetir entre detecções. O arquivo HTML antigo não
carrega a nova categoria: gere outro com os nomes `003`. O JSON
exportado não altera o GOLD nem as detecções originais.

Depois de classificar manualmente os FP, não use o resultado para
`auto-filter` nem treinamento neste mesmo CLIP024. Primeiro descreva
a distribuição por papel e proponha filtro conservador de área de campo
(com margem, nunca eliminação automática perto dos limites), e
classificador de papel com outra amostra DEVELOPMENT independente.
Árbitros em campo não devem ser removidos por geometria pura.

## 7.4.4 — painel único de revisão TP / FP / FN com correções propostas

A partir do feedback do treinador no CLIP024, a auditoria agora apresenta
**causas observadas e ações de engenharia a investigar** para cada FP e
FN; a opção **Incluir TP (verificar pareamento correto)** também oferece
revisão de TPs geométricos suspeitos. A listagem de ocorrências é exibida
em cartões expansíveis, cada qual com **Ampliar ocorrência**, **O que
observa neste frame?**, **Correção a investigar** e **Observação opcional**.
A classificação proposta pode preencher uma sugestão de engenharia, mas
**não executa** a ação, não altera GOLD, boxes, scores nem benchmark.

Catálogo principal de diagnósticos e hipóteses de melhoria:

| Tipo | Causa a verificar | Melhoria a investigar |
| --- | --- | --- |
| FP | Árbitro em campo | Classificador de papel atleta × árbitro |
| FP | Árbitro fora do campo | Classificação de papel + localização relativa às linhas |
| FP | Pessoa na sideline | Máscara/ROI com margem, sem descartar jogadores no limite |
| FP | Atleta real com caixa deslocada | Refinamento de bounding box / teste de IoU |
| FP | Caixa duplicada | Auditoria de NMS/deduplicação |
| FP | Objeto/sombra | Auditoria de falsos alarmes do detector |
| FP | Pessoa omitida no GOLD | Nova revisão humana do GOLD, em outro arquivo |
| FN | Atleta pequeno | Tiling/crops em alta resolução |
| FN | Atletas agrupados | Detecção em região densa/overlap |
| FN | Oclusão parcial | Combinação temporal de frames independentes |
| FN | Sombra/contraste | Experimento controlado de imagem/iluminação |
| FN | Predição deslocada | Revisão de regressão de caixas/pareamento IoU |
| FN | Atleta visível completamente perdido | Avaliar detector especializado em futebol americano |
| FN | Caixa GOLD possivelmente inadequada | Revisão humana do GOLD em versão nova |
| TP | Match correto | Manter como exemplo positivo, sem mudanças |
| TP | Caixa imprecisa mas IoU ≥0,50 | Estudar ajuste de localização |
| TP | Par geométrico suspeito | Auditoria de associação e identidade |
| TP | ID GOLD questionável | Revisão humana de identidade, sem promoção automática |

Todo tipo também tem opção **Indeterminado**, para não forçar uma
classificação que as imagens não permitem. Uma seleção gera uma
`proposedCorrection` sugerida, editável e separada de `reason`.
O arquivo **Exportar revisão JSON** cobre todas as ocorrências
(incluindo `UNREVIEWED`) e guarda tipo, frame, detectionId,
annotationId, athleteId, score, IoU, motivo, ação proposta, observação
e SHA-256 dos inputs. Contrato:
`VQC-7.4.4-MANUAL-DETECTION-ERROR-REVIEW-01`. As classificações
FP também incluem `humanRole` e `humanFieldLocation`.
O JSON não incorpora os JPEGs; o HTML **incorpora** e é privado.

**Atenção:** abrir o HTML `003` anterior não mostrará esta revisão
unificada. A nova versão é `004`; não reutilize nem sobrescreva
resultados anteriores. Se revisou FPs no HTML anterior, exporte a
triagem anterior antes de fechar; ela não é importada automaticamente
para a revisão 004.

```powershell
$ErrorActionPreference = "Stop"
$repo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
Set-Location -LiteralPath $repo
if (@(git status --porcelain).Count -gt 0) { throw "Alteracoes locais presentes" }
if ((git branch --show-current) -ne "experiment/roboflow-player-perception") { throw "Branch incorreta" }
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw "Falha no Git" }

$html = Join-Path $clip "audit-rfdetr-full-review-004.html"
$summary = Join-Path $clip "audit-rfdetr-full-review-004.json"
foreach($file in @($html,$summary)){ if(Test-Path -LiteralPath $file) { throw "Resultado ja existe: $file" } }
& $py "scripts/audit-player-detection-errors-offline.py" `
    --manifest (Join-Path $clip "dense\dense-manifest.json") `
    --gold (Join-Path $clip "coach-gold-temporal-manual-002.json") `
    --detections (Join-Path $clip "rfdetr-native-detections-001.json") `
    --benchmark (Join-Path $clip "benchmark-temporal-manual-002\rfdetr-visual.json") `
    --out-html $html --out-summary $summary --development-confirmed
if ($LASTEXITCODE -ne 0) { throw "Auditoria bloqueada" }
Start-Process -FilePath $html
```

Se a revisão resultar em hipóteses de mudança no detector ou política
de campo, qualquer novo algoritmo deverá ser testado com outros clips
DEVELOPMENT independentes e jamais ajustado ao HOLDOUT ou promovido
a produção a partir destes cinco frames.

## Critérios de comparação

1. **Detector fixo**: os dois associadores recebem as mesmas caixas, scores,
   frames e timestamps. Alterar detector exige outro experimento.
2. **Contínuo**: observar `comparablePairs`, `unmatchedOpportunities`,
   `switchRate`, `matchedConfirmedDetections` e pontos associados, por
   câmera, clip e oclusão quando disponível.
3. **Não confundir cobertura com acerto**: um braço que abstém mais pode
   apresentar switches artificialmente menores. Switches brutos NÃO bastam.
4. **Robustez**: testar cruzamento, grupos próximos, períodos sem detecções,
   zoom/pan/cut, jogadores pequenos, jersey semelhante, árbitros e atletas
   bloqueados pela linha ofensiva.
5. **Sem promoção automática**: não há limiar universal pré-certificado. O
   relatório é DESCRIPTIVE_DEVELOPMENT_ONLY e exige nova revisão formal para
   qualquer adoção. Não ajustar thresholds com o GOLD reservado.

## Restrições de evidência e identidade

- `tracker_id` é apenas um identificador interno do algoritmo; não é jersey,
  athleteId humano, posição tática nem prova de identidade estável.
- Uma caixa detectada não prova quantos jogadores existem; ausência de caixas
  nunca significa ausência de atleta.
- O ByteTrack é alimentado por frames amostrados do VQC, não por PTS reais.
  `FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS` permanece explícito.
- São produzidos segmentos separados após lacunas. A recuperação de um ID
  numérico não certifica reidentificação e nunca vira motion/shift.
- O ByteTrack não faz estabilização de câmera. Mesmo pontos contínuos podem
  representar movimento de câmera e não movimento de jogador.
- `canUseInTacticalAnalysis=false`,
  `canUseInProduction=false`, `automaticMotionApproval=false`,
  `canTrainOrSelectModel=false` permanecem obrigatórios.

## Próximas etapas (não implementadas neste PR)

- Comparar custo por frame e robustez por câmera com vídeos DEVELOPMENT diversos.
- Testar embeddings SigLIP **em trilha separada**, sem converter cluster de cor
  diretamente em ataque/defesa ou identidade real.
- Estudar sugestões automáticas de yard lines/hash marks para calibragem,
  preservando a confirmação humana e o mapeamento existente em
  `shared/fieldCalibration.ts`.
- Só depois decidir se há razão para integrar algum novo método ao supervisor
  de trajetórias 7.3.4, mantendo os contratos atuais e o HOLDOUT lacrado.

## Referências

- [Roboflow Sports, exemplo histórico ByteTrack](https://github.com/roboflow/sports/blob/main/examples/soccer/main.py)
- [Roboflow Trackers, ByteTrackTracker atualizado](https://github.com/roboflow/trackers/blob/develop/src/trackers/core/bytetrack/tracker.py)
- [Supervision, aviso de remoção de sv.ByteTrack](https://supervision.roboflow.com/how_to/track_objects/)
- [Roboflow Sports, TeamClassifier](https://github.com/roboflow/sports/blob/main/sports/common/team.py)
- [Roboflow Sports, ViewTransformer](https://github.com/roboflow/sports/blob/main/sports/common/view.py)
- [VQC — regras de engenharia](../AGENTS.md)

**Critério para declarar resultados:** somente logs reais de execução nos
mesmos dados de DEVELOPMENT, com SHA-256 e revisores registrados. Testes
sintéticos, CI ou existência de código NÃO comprovam precisão esportiva.
