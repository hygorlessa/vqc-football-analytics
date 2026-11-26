# VQC 7.3.2 — Fase 2C: detector local e associação conservadora

## Entrega e limites

A branch de desenvolvimento recebeu dois backends de **inferência real de pessoas** no Python/OpenCV:

- **HOG**: classificador HOG/SVM de pedestres embutido no OpenCV, com CPU e sem pesos externos. Útil para verificar o pipeline de ponta a ponta; **não é um bom detector para filmagem All-22 aérea**. Falsos negativos, inclusive zero detecções, são esperados.
- **YOLOX ONNX COCO**: um backend mais promissor que só opera se o operador fornecer **pesos ONNX locais e licenciados**, compatíveis com a saída Nx85, 80 classes, pessoa como classe 0 e strides 8/16/32. Sem P6. Suporta cabeçalho raw/decoded. Não baixa pesos, não treina e não faz chamadas remotas. Pesos de terceiros ainda não foram homologados nesta versão.

O script gera o contrato VQC-7.3.2-PLAYER-DETECTIONS-01, usando os SHA-256 e timestamps do dense-manifest.json. Importa os JPEGs **reais** do diretório local, valida identidade do run, sequência, integridade de cada imagem, tamanho e localização segura dos arquivos.

Foi adicionado um algoritmo de **associação conservadora de detecções** em TypeScript. Ele cria segmentos temporários candidate-track-*, por proximidade e correspondência de tamanho, exigindo correspondência única mútua. Ambiguidade, grandes saltos ou desaparecimentos interrompem a trajetória em vez de simular continuidade. Nenhum dos dois módulos identifica uniformes, número da camisa ou identidade comprovada.

## Instalação local (Antigravity / Windows)

Usar um ambiente virtual Python separado e fora da pasta do Git. Primeiro confirmar se o Python 3.11 está instalado:

~~~powershell
py -3.11 --version
py -3.11 -m venv "$env:USERPROFILE\vqc-detector-env"
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" -m pip install --disable-pip-version-check opencv-python-headless==4.12.0.88 numpy==2.2.6
~~~

Todos os dados dos clipes, modelos e saídas devem permanecer fora do repositório.

### Executar o baseline real do OpenCV

O dense-manifest.json precisa ter sido gerado pelo comando npm run dense:offline, para frames de desenvolvimento com snap realmente confirmado.

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/detect-players-offline.py --manifest "C:\VQC-media\example-dense\dense-manifest.json" --out "C:\VQC-media\example-hog-detections.json" --backend hog
~~~

O arquivo JSON de saída deve ser novo. Em geral o HOG detecta mal jogadores pequenos, parcialmente ocultos e vistos de cima. Um frame sem caixas **não** significa ausência de jogadores.

### Rodar YOLOX ONNX local, se houver modelo compatível

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/detect-players-offline.py --manifest "C:\VQC-media\example-dense\dense-manifest.json" --out "C:\VQC-media\example-yolox-detections.json" --backend yolox --model "C:\VQC-models\yolox-coco.onnx" --yolox-head raw --input-size 640 --min-score 0.5
~~~

Os caminhos são fictícios. O arquivo .onnx **não** é entregue ou baixado pelo VQC. Se a exportação retornar caixas já decodificadas no espaço 640x640, usar --yolox-head decoded. Outras saídas não são interpretadas automaticamente. A importação de pesos deve observar licença e proveniência.

### Rodar RF-DETR local (experimental)

Estado: IMPLEMENTADO e TESTADO COM MATERIAL SINTÉTICO. **Não** está validado por treinador nem homologado em vídeo real. Em medição local de 2026-11-11 o RF-DETR base teve recall melhor que o detector de laboratório, mas não passou na confirmação pré-registrada por excesso de caixas extras, então **não é o detector padrão**.

Este backend exige `torch` e `transformers` num ambiente virtual local próprio; o `vqc-detector-env` (só OpenCV e numpy) não basta. O `--model` é uma **pasta** local no formato Hugging Face transformers, com `config.json`, `preprocessor_config.json` e `model.safetensors`. O script não baixa nada: força `HF_HUB_OFFLINE=1`, recusa pastas incompletas e recusa qualquer `model_type` diferente de `rf_detr`.

~~~powershell
& "C:\caminho\do\venv-com-torch\Scripts\python.exe" scripts/detect-players-offline.py --manifest "C:\VQC-media\example-dense\dense-manifest.json" --out "C:\VQC-media\example-rfdetr-detections.json" --backend rfdetr --model "C:\VQC-models\hf\rf-detr-base" --rfdetr-mode full --min-score 0.25
~~~

Os caminhos são fictícios. Dois modos, os únicos medidos:

- `full` (padrão): quadro inteiro, sem ampliação e sem NMS.
- `tiles`: amplia o quadro 2x, recorta em blocos de 640 px com passo 480 e funde as caixas com NMS 0,5. Teve o melhor recall em filmagem distante (jogadores com cerca de 42 px); fica lento sem GPU. **Só para filmagem distante.**

O detector marca **pessoas**: jogadores, árbitros e quem estiver na lateral. Ele não separa uns dos outros.

Limitações conhecidas do modo `tiles`, vistas por um revisor em um snap de DEVELOPMENT de filmagem próxima (2026-11-11):

- **Caixas duplas:** um jogador na borda de um bloco recebe uma caixa inteira e outra parcial, que o NMS 0,5 não funde. Não há supressão para isso; uma regra nova exige medição própria.
- **Jogadores sem caixa:** o contrato aceita no máximo 80 caixas por quadro e o script guarda as 80 de maior confiança. O `tiles` passou do limite em todos os quadros e jogadores ficaram de fora. O script avisa no terminal quando um quadro bate o limite.

O modo `full` não bateu o limite de 80 caixas, mas também erra. Nos 10 quadros pré-snap do mesmo snap (22 jogadores por quadro, `--min-score 0.25`), revisados visualmente por um operador:

- **Nenhum quadro teve os 22 jogadores com caixa própria.** Foram de 16 a 21 por quadro, 185 de 220 no total.
- **A perda está quase toda na linha ofensiva**, onde os corpos ficam encostados. Fora da linha, os jogadores tiveram caixa em praticamente todos os quadros.
- **A detecção pisca:** o mesmo jogador parado ganha e perde a caixa entre quadros a 0,2 s. Uma caixa que some não é ausência nem movimento do jogador.
- **70 das 255 caixas não eram jogador com caixa própria:** 37 de árbitros, 16 de staff na lateral, 10 repetidas sobre um jogador já marcado, 6 envolvendo dois jogadores colados e 1 não identificada.
- **Nenhuma caixa vazia** foi relatada.

Isso é observação de um revisor em um snap de filmagem próxima, sem caixas de referência nem critério de IoU, com alguns totais deduzidos da soma das caixas. **Não é métrica** de precisão ou recall.

**Use `--min-score 0.25` com o RF-DETR.** No primeiro quadro, jogadores corretos apareceram com confiança entre 0,26 e 0,35, e a caixa que cobria dois jogadores tinha confiança maior que as caixas corretas deles. Com o padrão 0,5 do script, cerca de metade das caixas some, jogadores incluídos; subir o limiar não remove as caixas repetidas.

O `--min-score` continua com o padrão 0,5 do script, pensado para HOG e YOLOX; a medição usou 0,25. A fusão de caixas aqui usa o NMS do OpenCV sobre pixels arredondados e o limite de 80 caixas por quadro já existente, então os números da medição de laboratório **não** foram refeitos com este script. Confira a licença dos pesos (Apache-2.0 no cartão do modelo consultado em 2026-11-11) antes de importar. Para rodar o teste de inferência real, opcional e ignorado na CI, defina `VQC_RFDETR_MODEL_DIR` com a pasta local do modelo.

#### Remover caixas repetidas (`--drop-repeated`, opcional, desligado por padrão)

Só com `--backend rfdetr`. Quando uma caixa tem 90% ou mais da sua área dentro de outra, as duas são tratadas como a mesma pessoa e a de menor confiança é descartada. O `detectorVersion` ganha o sufixo `-droprepeated90`, para a saída não se confundir com a de uma rodada sem a opção.

Estado: IMPLEMENTADO e TESTADO COM MATERIAL SINTÉTICO. **Não** está validado por treinador como etapa do produto nem homologado em vídeo real.

Origem do 90% (laboratório local, 2026-11-12, um revisor, modo `full`, `--min-score 0.25`): em 4 pares apontados pelo operador em três jogos, a caixa menor estava 98 a 99% dentro da maior, e nenhum outro par dos mesmos quadros passava de 81%. Em teste pré-registrado com rótulos que já existiam, a regra resolveu 9 de 9 pares "mesmo jogador" de um snap e não removeu nenhuma caixa em 154 caixas de dois outros jogos em que o operador tinha declarado não haver repetidas (0 remoções não apontadas em 387 caixas).

Limites:
- **Poucos casos independentes:** os 9 pares vêm de 9 quadros do mesmo snap (dois ou três jogadores repetidos), e a sobreposição deles já tinha sido calculada antes para uma regra de 50%, que apagava um jogador real (vizinhos de linha a 65%).
- **Não resolve a caixa que cobre dois jogadores.** Uma caixa que contém duas ou mais caixas é deixada como está, junto com as de dentro: a tentativa de remover a caixa de grupo acertou 0 de 2 casos.
- **Dois jogadores realmente sobrepostos na imagem** (um na frente do outro) podem passar de 90% e um deles seria descartado. Não foi observado, mas não foi procurado.
- Não foi medido com `--rfdetr-mode tiles`, HOG ou YOLOX.

### Conferir as detecções e produzir tracklets offline

~~~powershell
npm run detections:review -- "C:\VQC-media\example-dense\dense-manifest.json" "C:\VQC-media\example-hog-detections.json"
npm run tracks:offline -- "C:\VQC-media\example-dense\dense-manifest.json" "C:\VQC-media\example-hog-detections.json" "C:\VQC-media\example-tracklets-new.json"
~~~

Os IDs candidate-track-* são **temporários**, não identidades de atletas. Os registros nunca recebem motion confirmado:
playerIdentity = UNVERIFIED; cameraStabilization = NOT_VERIFIED; motion = UNKNOWN;
automaticMotionApproval = false; canUseInTacticalAnalysis = false.

A associação só aceita um conjunto completo de frames que passe pelo verificador de hash e linhagem. Quadros com zero caixas são mantidos como observação inconclusiva, não prova negativa. Cruzamentos, pan da câmera e oclusões podem dividir um mesmo atleta em segmentos diferentes; o código não tenta recuperar trajetórias perdidas sem evidência.

## Garantias de isolamento

- Não altera as 12 imagens canônicas, Film Tagger, QC, RawObservations, SnapMaster, Firestore, GCS, tendências ou Game Plan.
- Não há upload, deploy, alteração retroativa de auditorias, download automático de modelos ou chamadas Vertex.
- O histórico de HOLDOUT não entra em treinamento, ajuste de thresholds, testes ou prompts.
- Todos os dados e detecções ficam no disco local.
- Não afirma que scores de detectores são confiança de identidade nem precisão tática.

## Testes e aceite

~~~powershell
npm run lint
npm test
npm run build
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" -m unittest discover -s tests -p test_offline_person_detector.py -v
~~~

O GitHub Actions utiliza Python 3.11, OpenCV headless e NumPy somente para executar testes offline adicionais. Os testes Python incluem inferência HOG em JPEG sintético, adulteração de mídia e interpretação do head YOLOX em tensores sintéticos. Ainda **não** incluem avaliação com pesos ONNX reais nem teste de precisão com jogadores de um filme real.

## Próximo marco

Aferir detecção real de atletas em um dataset de desenvolvimento anotado por treinador, medir recall, precision, taxa de falsos positivos e *ID switches*; comparar o YOLOX licenciado e ajustado à perspectiva All-22 contra o HOG. Validar compensação de câmera com homografia, identificação de jersey, temporalidade PTS exata e painel de revisão do treinador **antes** de permitir qualquer promoção para os agentes táticos.

OpenCV 4.5+ adota Apache-2.0 e o pacote opencv-python possui wrapper MIT; modelos ONNX e datasets exigem verificação de licença específica.
