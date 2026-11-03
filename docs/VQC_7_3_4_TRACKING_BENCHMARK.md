# VQC 7.3.4-B — Benchmark reproduzível de tracking

## Estado e fronteira

Esta infraestrutura é um laboratório offline de `DEVELOPMENT`. Ela compara
posições previstas com o GOLD humano de trajetórias, mas não identifica atletas
por imagem, não classifica `motion`/`shift`, não determina estabilidade no snap e
não alimenta Film Tagger, QC, Formation Verifier, Tactical Analyst, Firestore ou
Game Plan.

Contratos:

- `VQC-7.3.4-TRACKING-INITIALIZATION-01`: somente as 22 identidades e caixas
  humanas do frame 0;
- `VQC-7.3.4-TRACKING-PREDICTIONS-01`: pixels, câmera, estados e trajetórias de
  um algoritmo/repetição;
- `VQC-7.3.4-TRACKING-BENCHMARK-01`: avaliação posterior contra o Trajectory GOLD.

Os schemas Zod ficam em
`server/analytics/trajectoryTrackingBenchmarkSchema.ts`. Os produtores e o
avaliador Python validam novamente hashes, cronologia, resolução e cobertura.

## Blindagem em dois processos

1. `prepare-trajectory-tracking-initialization.py` é o único componente do
   runner autorizado a abrir o COACH GOLD. Ele extrai somente o frame 0 e cria
   um pacote novo fora do Git.
2. `run-trajectory-trackers-offline.py` aceita apenas manifesto/JPEGs e esse
   pacote sanitizado. Sua CLI não possui argumento para COACH GOLD nem
   Trajectory GOLD.
3. O arquivo de predições é fechado antes da avaliação.
4. `evaluate-trajectory-tracking-offline.py` abre depois manifesto, COACH GOLD,
   Trajectory GOLD e predições para calcular métricas e gerar artefatos locais.

O runner não usa anotações humanas dos frames 1–9 para tracking, câmera,
thresholds, reinitialização ou associação.

## Semântica das posições

Sem um sidecar humano opcional de 22 pontos no frame 0, cada adapter acompanha o
centro geométrico da caixa inicial e exporta
`positionSemantics: BOX_GEOMETRIC_CENTER`. O avaliador preserva a referência
posterior como `TORSO_CENTER`, marca `centerSemanticsComparable: false` e não
renomeia o centro da caixa como tronco.

O Ciclo C implementa o sidecar `VQC-7.3.4-TRACKING-INITIAL-POINTS-01`, com 22 pontos
`TORSO_CENTER` clicados e confirmados individualmente por humano, revisor e hashes do
manifesto, COACH GOLD e frame 0. O extrator o aceita por `--initial-points` e produz
`VQC-7.3.4-TRACKING-INITIALIZATION-02`; nenhum ponto é inferido automaticamente.
Consulte `docs/VQC_7_3_4_MULTIATHLETE_SUPERVISOR.md`.

A normalização principal é congelada antes do run:

```text
NCE = erro de centro em pixels / diagonal da caixa humana do frame 0
```

O frame 0 não entra na acurácia. Como este GOLD piloto contém somente
`CENTER_POINT` nos frames 1–9, IoU permanece `null`. Deslocamento compensado usa
o frame 1 como origem comum para evitar transformar a caixa do frame 0 em um
ponto humano inexistente.

## Câmera comum

Antes de executar o adapter, o runner estima uma transformação affine parcial
entre frames consecutivos usando somente pixels:

- GFTT fora das caixas iniciais projetadas;
- Lucas–Kanade forward/backward;
- affine parcial com RANSAC;
- mínimos de inliers, razão de inliers e cobertura espacial;
- limites de residual, escala e rotação.

Cada saída registra matriz incremental, transformação frame 0 → frame atual,
inversa para estabilização, inliers, cobertura e residual. Uma transformação
rejeitada vira `ABSTAINED`; nenhuma matriz é inventada.

## Adapters

- `fixed_image`: mantém a caixa no mesmo pixel.
- `fixed_camera`: mantém a posição no referencial estabilizado e projeta-a pela
  transformação de câmera.
- `mil`: uma instância OpenCV TrackerMIL por ID; `update=false` gera `LOST`,
  nunca uma caixa congelada.
- `optical_flow_roi`: features dentro da ROI, checagem forward/backward e affine
  parcial robusta; perda interrompe a trajetória sem imputação.
- `template_multiscale`: template inicial, busca local em escalas congeladas e
  abstenção quando score ou separação de picos são insuficientes.

Os estados permitidos são `TRACKED`, `UNCERTAIN`, `LOST`, `OCCLUDED` e
`ABSTAINED`. Os adapters não declaram `OCCLUDED` automaticamente porque pixels
insuficientes não provam oclusão. Inicializar um tracker com um ID não confirma
visualmente que a identidade permaneceu correta.

## Configuração congelada e variabilidade

O objeto `VQC-7.3.4-TRACKING-CONFIG-01` é serializado integralmente em cada run e
possui SHA-256 canônico. OpenCV roda com um thread e OpenCL desativado. Cada
arquivo registra versões Python/OpenCV/NumPy, plataforma, seed, wall time, CPU e
pico de working set.

Execute repetições com seeds previamente escolhidas. O relatório mostra a
dispersão das médias de NCE; sinais de troca de identidade são apenas
`identitySwitchSuspicion` baseados na proximidade de outra referência humana e
exigem inspeção visual.

## Comandos PowerShell em DEVELOPMENT autorizado

Todos os caminhos abaixo são placeholders sintéticos. As entradas devem ser
DEVELOPMENT autorizadas; as saídas devem ser novas e permanecer fora do
repositório.

### 1. Pacote cego do frame 0

```powershell
$root = "C:\VQC-private\development\synthetic-pilot"
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/prepare-trajectory-tracking-initialization.py `
  --manifest "$root\frames\dense-manifest.json" `
  --coach-gold "$root\coach-gold.json" `
  --out "$root\tracking-initialization-new.json"
```

### 2. Um run cego

```powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/run-trajectory-trackers-offline.py `
  --manifest "$root\frames\dense-manifest.json" `
  --initialization "$root\tracking-initialization-new.json" `
  --algorithm fixed_image --repetition 1 --seed 73401 `
  --out "$root\tracking-fixed-image-r01.json"
```

Valores de `--algorithm`: `fixed_image`, `fixed_camera`, `mil`,
`optical_flow_roi`, `template_multiscale`.

### 3. Avaliação posterior

```powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/evaluate-trajectory-tracking-offline.py `
  --manifest "$root\frames\dense-manifest.json" `
  --coach-gold "$root\coach-gold.json" `
  --trajectory-gold "$root\trajectory-gold.json" `
  --predictions "$root\run-1.json" "$root\run-2.json" `
  --out-json "$root\trajectory-benchmark-new.json" `
  --out-csv "$root\trajectory-benchmark-new.csv" `
  --assets-dir "$root\trajectory-benchmark-new-assets"
```

## Métricas e interpretação

O CSV possui uma linha por algoritmo, repetição, atleta e frame posterior:

- erro de centro em pixels e NCE;
- erro de centro no espaço compensado;
- erro de deslocamento compensado relativo ao frame 1;
- erro acumulado de passos da trajetória;
- estado, cobertura, visibilidade humana e suspeita de identidade;
- IoU sempre `null` neste piloto.

O JSON agrega por run, algoritmo, atleta e frame, incluindo cobertura,
fragmentações, retomadas, tempo, CPU, memória e dispersão entre repetições.
Gráficos e overlays são diagnósticos locais, não evidência tática automática.

### Estratificação obrigatória da referência multiclipes

`VQC-7.3.4-MULTICLIP-TRACKING-BENCHMARK-02` impede que centros apenas repetidos
sejam tratados como novas observações humanas. Cada linha registra método,
independência, frame de origem e um dos estratos abaixo:

- `INDEPENDENT_MANUAL`: métrica primária de acurácia;
- `CONFIRMED_REPEAT`: diagnóstico secundário de concordância, publicado em
  seção separada;
- `NON_MEASURABLE`: sem posição humana utilizável, nunca convertido em acerto.

Cobertura, perdas e abstenções operacionais usam todas as oportunidades dos
frames posteriores. Erros de centro, NCE, deslocamento e trajetória da seção
primária usam somente `INDEPENDENT_MANUAL`. O relatório não publica média de
acurácia combinando os estratos. O CSV preserva todas as linhas e sua
proveniência para auditoria.

## Verificação

```powershell
npm run lint
npm test
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" -m unittest discover -s tests -p "test_offline_*.py" -v
npm run build
git diff --check
```

Não executar release, Vertex, upload, HOLDOUT ou deploy como parte deste fluxo.
