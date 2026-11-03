# VQC 7.3.4 — Trajectory GOLD humano

## Estado e finalidade

`VQC-7.3.4-TRAJECTORY-GOLD-01` é uma referência humana local para avaliar
tracking. Ela é `OFFLINE_TRACKING_BENCHMARK_REFERENCE_ONLY`, usa exclusivamente
dados `DEVELOPMENT` e não aprova formation, motion, shift, identidade obtida por
modelo ou qualquer conclusão tática.

O `VQC-7.3.3-COACH-GOLD-01` original continua imutável. O novo documento guarda
seu SHA-256 e reutiliza somente as 22 identidades e as caixas humanas do frame 0
como inicialização. Essas âncoras têm `independentObservation: false`: já eram
observações do GOLD anterior e não são contabilizadas novamente.

Frames posteriores começam sem coordenadas. A ferramenta transporta apenas a
lista de `athleteId`; não transporta pontos, caixas ou trajetórias e não recebe
saídas de HOG, MIL, YOLOX ou qualquer outro detector/tracker.

## Linhagem obrigatória

O documento final contém valores lidos dos arquivos locais, nunca exemplos
preenchidos pela ferramenta:

- `snapId`, `analysisRunId`, `evidenceVersion` e `sourceVideoSha256`;
- `sourceManifestSha256` dos bytes do `dense-manifest.json`;
- `sourceCoachGoldSha256` dos bytes do GOLD 7.3.3;
- índice, SHA-256, timestamp e `timestampSemantics` de cada JPEG;
- para cada identidade importada, `sourceFrameIndex: 0` e o
  `sourceAnnotationId` do GOLD original.

O anotador valida novamente manifesto, GOLD e JPEGs antes de cada salvamento.
O arquivo final deve ser um caminho novo. O GOLD de origem nunca é aberto para
escrita.

## Semântica espacial

Cada registro usa exatamente um dos tipos abaixo:

### `CENTER_POINT`

- É um ponto humano marcado no centro visual do tronco (`TORSO_CENTER`).
- Possui `center`, `pointSemantics: "TORSO_CENTER"` e `box: null`.
- Não é o centro geométrico derivado de uma caixa.
- Não participa de IoU. Pode participar apenas de métricas de distância entre
  pontos com a mesma semântica.

### `BOUNDING_BOX`

- É a menor caixa humana razoável que envolve a extensão visível do atleta.
- Possui `box`, `center: null` e `pointSemantics: null`.
- Seu centro geométrico pode ser derivado posteriormente e deve ser identificado
  como `BOX_GEOMETRIC_CENTER`, nunca como observação `TORSO_CENTER`.
- IoU só pode ser calculado quando referência e previsão possuem caixas
  comparáveis no mesmo frame e sistema de coordenadas. Caso contrário, a métrica
  é `null`/não comparável.

### `UNOBSERVED`

- Não possui `center`, `box`, `pointSemantics` ou `visibility`.
- É obrigatório para estados sem posição observável.

## Presença e visibilidade

| Estado | Semântica | Coordenadas |
| --- | --- | --- |
| `PRESENT` | Atleta localizável; visibilidade `CLEAR`, `PARTIAL` ou `HEAVILY_OCCLUDED` | Exatamente um ponto ou uma caixa |
| `OCCLUDED` | Atleta conhecido está totalmente oculto no frame | Nenhuma |
| `OUT_OF_FRAME` | Atleta conhecido não está dentro do enquadramento | Nenhuma |
| `UNCERTAIN` | Presença, identidade ou localização não pode ser estabelecida com segurança | Nenhuma |

`OCCLUDED`, `OUT_OF_FRAME` e `UNCERTAIN` são declarações humanas explícitas,
não coordenadas interpoladas. Se uma parte visível ainda permite localização,
use `PRESENT` com a visibilidade adequada.

## Confirmação e proveniência por registro

- Frame 0: `ANCHORED_FRAME_0`, `independentObservation: false`, com referências
  ao frame e à anotação de origem. A interface não permite editar sua geometria,
  mas exige confirmação explícita de cada atleta.
- Frames 1..N, posição humana: `MANUAL_OBSERVATION`,
  `independentObservation: true`.
- Frames 2..N, centro repetido após comparação humana com os pixels atuais:
  `MANUAL_CONFIRMED_PREVIOUS_CENTER`, `independentObservation: false` e
  `sourceFrameIndex` igual ao frame imediatamente anterior. Somente
  `CENTER_POINT` com semântica `TORSO_CENTER` pode usar esse método.
- Frames 1..N, estado sem posição: `MANUAL_VISIBILITY_STATE`,
  `independentObservation: true`.
- Toda marca começa como `DRAFT`. O revisor confirma cada atleta/frame como
  `HUMAN_CONFIRMED` e só depois confirma o frame como `COACH_REVIEWED`.
- Um documento final incompleto é rejeitado tanto no navegador quanto no
  servidor.

## Rascunho local

`VQC-7.3.4-TRAJECTORY-DRAFT-01` pode conter frames e atletas pendentes. Ele usa
a mesma linhagem do documento final, é salvo atomicamente em arquivo separado e
pode ser retomado apenas se os hashes atuais do manifesto, GOLD e JPEGs ainda
corresponderem. O rascunho nunca é aceito como GOLD final e jamais sobrescreve o
GOLD 7.3.3 ou uma saída final existente.

Ghosting fica desligado por padrão. Quando habilitado, mostra exclusivamente a
marcação humana do frame anterior, com identificação visual de auxílio. Ele não
preenche o frame atual, não confirma registros e não é exportado como observação.

A repetição assistida é distinta do ghosting. Ela projeta somente um
`TORSO_CENTER` humano e confirmado do frame imediatamente anterior, em ciano e
como prévia local. A prévia não entra no rascunho. O registro só é criado após
o treinador confirmar visualmente que o centro se manteve; sua proveniência de
cópia permanece explícita e ele não é contado como observação independente.

O modo em lote aplica essa mesma prévia a todos os atletas elegíveis do frame.
O treinador pode corrigir exceções individualmente antes de confirmar o lote.
A confirmação em lote abrange explicitamente centro e visibilidade; registros
já existentes não são substituídos, e atletas sem um `TORSO_CENTER` confirmado
no frame imediatamente anterior permanecem pendentes.

Quando a origem é um `CLIP_ANCHOR` multiclipes que já contém os 22 pontos
humanos `TORSO_CENTER`, esses pontos podem alimentar a prévia do frame 1 sem
alterar os registros de âncora exportados no frame 0. A linhagem continua sendo
o hash do `CLIP_ANCHOR`, e a confirmação do frame 1 permanece obrigatória.

## Recuperação fail-closed de exportação legada

Uma exportação legada incompatível nunca é convertida diretamente em GOLD nem
em registros confirmados. Com `--recover-legacy` e o SHA-256 esperado, o
anotador lê o arquivo somente para extrair candidatos locais e cria:

- um rascunho canônico separado, contendo somente as 22 caixas imutáveis do
  frame 0; os frames posteriores continuam vazios;
- um sidecar `*.draft.json.recovery.json` com caminho, SHA-256 e coordenadas
  legadas preservadas como `PENDING_HUMAN_REVIEW`.

Na interface, cada candidato aparece em magenta e não é uma observação. O
revisor deve compará-lo com os pixels originais, confirmar explicitamente sua
semântica e adotá-lo como rascunho. Depois disso ainda são necessárias a
confirmação do atleta e a confirmação do frame. A declaração legada
`MANUAL_OBSERVATION` não é interpretada como prova de independência.

O argumento antigo `--detection-gold` é rejeitado. A origem humana correta é
sempre `--source-gold`. O processo também registra o SHA-256 do próprio
exportador e bloqueia salvamentos se o script for alterado enquanto o servidor
estiver aberto; nesse caso, encerre a sessão antiga e inicie outra.

## Isolamento no benchmark

1. O tracker recebe os pixels autorizados e somente as âncoras humanas do frame
   0.
2. O arquivo final de trajetórias dos frames 1..N permanece inacessível à
   execução do tracker.
3. Somente após o término do run o avaliador abre as duas saídas e calcula
   métricas.
4. Caixas permitem IoU; `CENTER_POINT` permite distância de centro compatível;
   estados não observáveis entram em cobertura, perda e abstenção.
5. Nenhuma métrica geométrica gera automaticamente `SNAP_MOTION`,
   `PRE_SNAP_SHIFT` ou `STATIC_SET`.

## Execução em DEVELOPMENT autorizado

Execute a partir da raiz do repositório. Os caminhos abaixo são placeholders
sintéticos: substitua-os por arquivos DEVELOPMENT autorizados, sempre fora do
Git, e escolha nomes novos caso a saída ou o rascunho já existam.

```powershell
$root = "C:\VQC-private\development\synthetic-pilot"
$legacySha256 = "<EXPECTED_LEGACY_SHA256>"
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/annotate-trajectories-offline.py --manifest "$root\frames\dense-manifest.json" --source-gold "$root\coach-gold.json" --out "$root\trajectory-gold-new.json" --draft "$root\trajectory-gold-new.draft.json" --recover-legacy "$root\trajectory-gold-legacy.json" --recover-legacy-sha256 $legacySha256
```

Para preparar e validar os dois arquivos de recuperação sem abrir o servidor,
acrescente `--prepare-recovery-only`. Execute depois o mesmo comando sem essa
opção para revisar as coordenadas recuperadas e produzir a saída final somente
após as confirmações exigidas.

O servidor escuta apenas em `127.0.0.1`, não carrega fontes remotas, não envia
mídia e não possui integração com agentes táticos, Vertex, Firestore ou GCS.
