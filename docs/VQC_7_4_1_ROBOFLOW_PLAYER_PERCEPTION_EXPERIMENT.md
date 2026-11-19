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
