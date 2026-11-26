# VQC 7.4.7 — Player Role Classification (fase humana, offline)

**Estado:** código implementado em branch experimental, testes CI e piloto real pendentes.
**Nenhum classificador automático de funções foi treinado nesta fase.**
Nenhum deploy; dados reais, GOLD, HOLDOUT e pesos permanecem fora do Git.

## Base e escopo

No CLIP024, o marco 7.4.6 preservou 109 TP e reduziu os FP de 265
para 59 em cinco frames da mesma jogada (F1 0,784173). A etapa 7.4.7
permite revisar **as 168 caixas retidas após a seleção espacial**,
sem revelar quais eram TP/FP. Mostrar apenas as 59 FP previamente
conhecidas enviesaria a anotação.

### Arquivos

- `scripts/vqc-role-review-contract-offline.py`: invariantes
  de evidência e revisão humana por `(frameIndex, detectionId)`.
- `scripts/review-field-aware-roles-offline.py`: HTML privado, frames
  com SHA-256 verificado, zoom, pan, recorte ampliado, seletores de
  origem/zona/frame, atalhos de teclado e exportação JSON manual.
- `scripts/evaluate-field-aware-roles-development-offline.py`:
  `propose` sem GOLD e `evaluate` somente após congelar a proposta.
- `tests/test_offline_player_roles_747.py`: fixtures sintéticas
  para perfis humanos, perdas de TP, abstenção e hashes.
- `tests/vqc-player-role-review-ui.test.ts`: validação da interface
  sem acesso a mídias privadas.

### Rótulos humanos

| Tecla | Papel humano | Política *apenas hipotética* |
|---|---|---|
| 1 | ATHLETE (atleta) | Preservar |
| 2 | OFFICIAL (árbitro) | Excluir na simulação |
| 3 | TEAM_STAFF (staff) | Excluir na simulação |
| 4 | OTHER_PERSON (não participante) | Excluir na simulação |
| 0 | UNKNOWN (incerto) | Preservar |
| — | Sem revisão | Preservar |

O review permite **marcar só os casos claros**; não há necessidade
de classificar as 168 caixas. O mesmo indivíduo em frames diferentes
não recebe rótulo ou ID propagado automaticamente. A marcação é de
**função**, não treinamento de identidade temporal.

Os contratos versionados são
`VQC-7.4.7-HUMAN-ROLE-REVIEW-01`,
`VQC-7.4.7-ROLE-SELECTION-PROPOSAL-01` e
`VQC-7.4.7-ROLE-PAIRED-EVALUATION-01`.

## A. Abrir editor sem consultar o GOLD

Não alterar o checkout atual do outro agente. Criar worktree
isolado para `experiment/vqc-7.4.7-player-roles`:

```powershell
$ErrorActionPreference = "Stop"
$sourceRepo = "$env:USERPROFILE\Downloads\vqc-roboflow-bytetrack"
$repo = "$env:USERPROFILE\Downloads\vqc-role-747"
$clip = "$env:USERPROFILE\vqc-lab\clip024-gold"
$dir = Join-Path $clip "dense-tiles-pilot-001"
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"

Set-Location -LiteralPath $sourceRepo
if (@(git status --porcelain).Count -gt 0) { throw "Alteracoes locais: nao sobrescrever" }
git fetch origin experiment/vqc-7.4.7-player-roles
if ($LASTEXITCODE -ne 0) { throw "Fetch falhou" }
if (Test-Path -LiteralPath $repo) { throw "Worktree ja existe" }
git worktree add --detach $repo origin/experiment/vqc-7.4.7-player-roles
if ($LASTEXITCODE -ne 0) { throw "Falha criando worktree" }
Set-Location -LiteralPath $repo

& $py -m unittest discover -s tests -p "test_offline_player_roles_747.py" -v
if ($LASTEXITCODE -ne 0) { throw "Testes locais falharam" }

$manifest = Join-Path $clip "dense\dense-manifest.json"
$polygon = Join-Path $env:USERPROFILE "Downloads\vqc-clip024-field-polygon-manual-001.json"
$baseline = Join-Path $clip "rfdetr-native-detections-001.json"
$tiled = Join-Path $dir "rfdetr-dense-tiled-detections.json"
$fieldProposal = Join-Path $dir "field-zone-proposal-746-001.json"
$editor = Join-Path $clip "field-aware-roles-editor-747-001.html"

foreach ($f in @($py,$manifest,$polygon,$baseline,$tiled,$fieldProposal)) {
 if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "Ausente: $f" }
}
if (Test-Path -LiteralPath $editor) { throw "Nao sobrescrever HTML" }

& $py scripts/review-field-aware-roles-offline.py `
 --manifest $manifest --polygon $polygon `
 --baseline $baseline --tiled $tiled `
 --field-proposal $fieldProposal --out-html $editor `
 --development-confirmed
if ($LASTEXITCODE -ne 0) { throw "Editor bloqueado" }
Start-Process -FilePath $editor
```

No editor, clique na caixa ou no ID lateral, examine o recorte ampliado
e use 1/2/3/4/0. Marque somente o que for confiável. Confirme a
revisão para exportar
`Downloads\vqc-clip024-human-role-review-747-001.json`.
Verifique o nome real caso o navegador salve com `(1)`.

**Privacidade:** HTML inclui imagens privadas em base64; não publicar.
O JSON não inclui JPEG, não contém GOLD e não identifica pessoas por
nome ou número de camisa.

## B. Congelar proposta role-aware sem GOLD

```powershell
$review = Join-Path $env:USERPROFILE "Downloads\vqc-clip024-human-role-review-747-001.json"
$roleProposal = Join-Path $dir "role-selection-proposal-747-001.json"
if (-not (Test-Path -LiteralPath $review -PathType Leaf)) { throw "Revisao nao encontrada" }
if (Test-Path -LiteralPath $roleProposal) { throw "Proposta ja existe" }

& $py scripts/evaluate-field-aware-roles-development-offline.py propose `
 --manifest $manifest --polygon $polygon `
 --baseline $baseline --tiled $tiled `
 --field-proposal $fieldProposal --role-review $review `
 --out $roleProposal --development-confirmed
if ($LASTEXITCODE -ne 0) { throw "Proposta bloqueada" }
$r = Get-Content -LiteralPath $roleProposal -Raw | ConvertFrom-Json
[pscustomobject]@{
 Reviewed=$r.humanReviewedCount
 Unreviewed=$r.humanUnreviewedCount
 Excluded=$r.hypotheticallyExcludedByRole
 Retained=$r.hypotheticallyRetained
} | Format-List
$r.excludedByRole | Format-List
```

Este passo confere hashes e IDs com a proposta espacial previamente
congelada e não abre o GOLD. Nenhum detector/tracker é alterado.

## C. Avaliar depois com o GOLD (sem alterar a proposta)

```powershell
$gold = Join-Path $clip "coach-gold-temporal-manual-002.json"
$fieldEvaluation = Join-Path $dir "field-zone-evaluation-746-001.json"
$roleEvaluation = Join-Path $dir "role-selection-evaluation-747-001.json"
foreach ($f in @($gold,$fieldEvaluation,$roleProposal)) {
 if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "Ausente: $f" }
}
if (Test-Path -LiteralPath $roleEvaluation) { throw "Relatorio ja existe" }

& $py scripts/evaluate-field-aware-roles-development-offline.py evaluate `
 --manifest $manifest --polygon $polygon `
 --baseline $baseline --tiled $tiled `
 --field-proposal $fieldProposal --role-review $review `
 --role-proposal $roleProposal --gold $gold `
 --field-evaluation $fieldEvaluation --out $roleEvaluation `
 --development-confirmed
if ($LASTEXITCODE -ne 0) { throw "Avaliacao bloqueada" }

$r = Get-Content -LiteralPath $roleEvaluation -Raw | ConvertFrom-Json
@(
 [pscustomobject]@{Metodo="Field-Aware";TP=$r.metrics.fieldAware.tp;FP=$r.metrics.fieldAware.fp;FN=$r.metrics.fieldAware.fn;F1=$r.metrics.fieldAware.f1},
 [pscustomobject]@{Metodo="Field + revisao humana";TP=$r.metrics.fieldAndRole.tp;FP=$r.metrics.fieldAndRole.fp;FN=$r.metrics.fieldAndRole.fn;F1=$r.metrics.fieldAndRole.f1}
) | Format-Table -AutoSize
Write-Host "Perdas de atletas:"
$r.lostGoldMatchesVsFieldAware | Format-Table -AutoSize
```

Se um TP for excluído por um rótulo equivocado, o relatório lista
`frameIndex`, `annotationId` e `athleteId`. Não corrigir GOLD
para favorecer o novo método. Aferição num único clip conhecido
não comprova generalização. Antes de criar um modelo automático,
coletar labels em clipes DEVELOPMENT independentes, revisar
licenças e fazer validação sem vazamento de GOLD.
