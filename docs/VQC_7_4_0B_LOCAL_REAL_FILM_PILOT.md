# VQC 7.4.0-B — Piloto local HOG × YOLOX em frames DEVELOPMENT

**Status:** preparação da execução real; não há resultado com pesos YOLOX ou vídeos reais nesta PR. Branch isolada, sem deploy, sem chamadas Vertex, sem GCS/Firestore, sem treino, sem HOLDOUT e sem escrita em `main`.

## Objetivo e evidência

Executar os backends já existentes `detect-players-offline.py --backend hog` e `--backend yolox` no **mesmo** manifesto de quadros pré-snap, depois comparar ambos contra **as mesmas** caixas humanas revisadas em DEVELOPMENT, via VQC 7.4.0-A. Este marco **não inventa novos detectores** e não permite que detecções experimentais entrem no Film Tagger/QC/Scout.

A execução agora tem um comando guardado: `scripts/run-paired-detector-pilot-offline.py`.

- Checa direitos de uso confirmados por operador (`--model-license-reviewed`) e **SHA-256 esperado dos pesos obtido de fonte independente** (`--model-sha256`). Não basta calcular um hash local do arquivo desconhecido e declará-lo confiável.
- Verifica os hashes de cada JPEG original, cronologia/indexação do manifesto, split DEVELOPMENT, referência humana por frame, run/evidenceVersion e fonte SHA. O verificador completo de caixas/revisões fica no benchmark Zod existente após a inferência. A conferência humana da origem/licença da mídia continua externa.
- Exige arquivos pré-existentes localmente e diretório de resultados **novo**, fora do repositório. O modo `--preflight-only` valida entradas e **não cria diretório ou predições**.
- Bloqueia a saída se faltarem pesos, direitos, hashes, Node/tsx, JPEGs ou GOLD; interrompe o fluxo se o HOG, YOLOX ou benchmark falhar. Resultados parciais não são considerados aprovados; só `pilot-receipt.json` significa que todas as etapas concluíram.
- Preserva `baseline-hog.json`, `challenger-yolox.json`, `paired-report.json`, `paired-frames.csv` e hashes em `pilot-receipt.json`. Registra thresholds **predefinidos** e se o head YOLOX é raw/decoded, para evitar ajustes posteriores no conjunto reservado.
- Sem rede: só scripts locais Python, OpenCV, NumPy, Node/tsx já instalados. Não baixa modelos, não instala dependências, não chama LLM, não envia imagens a terceiros.

## Pré-requisitos Windows / Python 3.11

Usar o `vqc-detector-env` com OpenCV 4.12.0.88 e NumPy 2.2.6 já descrito em `docs/VQC_7_3_2_PHASE2C_LOCAL_DETECTOR.md`. Rodar `npm ci` no checkout isolado VQC 7.4.0-B para disponibilizar a CLI `tsx`. Confirmar que há **um** clipe development com `dense-manifest.json`, JPEGs `pre_000.jpg...`, e GOLD humano em formato `VQC-7.3.3-COACH-GOLD-01` com cada frame revisado.

Providenciar separadamente um **YOLOX COCO ONNX licenciado**, compatível com a interface **Nx85, strides 8/16/32, 80 classes, pessoa class 0, imagem quadrada 320/416/640, BGR sem normalização**. Há exports ONNX com geometria **raw** ou **decoded**; a escolha `--yolox-head` deve corresponder ao contrato do arquivo **antes** de analisar frames. A existência de um ONNX qualquer não prova que é esse YOLOX, nem que o OpenCV consegue carregá-lo. A licença do código YOLOX upstream é Apache-2.0; **verificar separadamente** termos/proveniência dos pesos e do dataset.

Referência do projeto upstream: https://github.com/Megvii-BaseDetection/YOLOX . Nenhum checkpoint/weight é colocado no Git, baixado automaticamente ou usado no CI.

## Primeiro validar sem inferência

Todos os caminhos são ilustrativos e devem ser substituídos pelos arquivos locais autorizados; nenhum é caminho comprovado da máquina do usuário.

~~~powershell
$py = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
$manifest = "C:\VQC-private\development\clip01\dense-manifest.json"
$gold = "C:\VQC-private\development\clip01\coach-gold.json"
$model = "C:\VQC-models\licensed-yolox-s.onnx"
$expectedModelSha = "<SHA256-PUBLICADO-PELA-FONTE-CONFIAVEL>"
$output = "C:\VQC-private\pilot-results\clip01-hog-vs-yolox-new"

& $py scripts/run-paired-detector-pilot-offline.py `
  --manifest $manifest `
  --coach-gold $gold `
  --model $model `
  --model-sha256 $expectedModelSha `
  --model-license-reviewed `
  --output-dir $output `
  --yolox-head decoded `
  --input-size 640 `
  --hog-min-score 0.5 `
  --yolox-min-score 0.5 `
  --preflight-only
~~~

**Após** conferir `PREFLIGHT_READY_NOT_ACCURACY_CERTIFIED`, executar o mesmo comando retirando `--preflight-only` com o **mesmo** diretório de saída novo. O runner cria a pasta uma única vez. Se falhar, **não** sobrescrever/continuar nos arquivos parciais: investigar o erro, corrigir origem ou compatibilidade e começar outra pasta nova.

`--min-score` de HOG e YOLOX **não** tem a mesma interpretação probabilística. Os parâmetros 0.5 são somente baseline de engenharia, não thresholds calibrados. Não alterar os thresholds repetidamente no mesmo clipe para alegar ganho de generalização. Comparar também precision/FP, não apenas recall.

## Condições para mensurar realmente

A primeira amostra será um clipe development autorizado e revisado, **não** um vídeo HOLDOUT/GOLD protegido. Registrar ângulo de câmera por revisão humana separada (All-22/Endzone/Drone/etc.); `cameraState=PAN/STATIC` no relatório mede **movimento**, não **ângulo**. Após o teste individual, estudar diversidade de pelo menos vários jogos e câmeras com amostras de snaps independentes e critério congelado. A referência humana deve ser revisada antes de qualquer predição; hashes e `COACH_REVIEWED` não comprovam consentimento, independência nem procedência.

**Limites:** não produz IDs confiáveis de jogadores, motion, shift, contagem tática comprovada, model-selection automático ou deploy. Mesmo quando relatório `COMPLETED_DEVELOPMENT_PILOT_NOT_CERTIFIED`, é apenas medição descritiva, sem claim de superioridade esportiva ou habilitação automática de agentes.

## Validação de engenharia no CI

`npm run lint`, `npm test` com testes específicos de pré-checagem e regressões de detecção, `python -m unittest discover -s tests -p 'test_offline_*.py' -v`, `npm run build`, fluxo offline Chromium e regras de segurança existentes, todos ligados ao SHA da branch. Testes usam **JPEGs sintéticos ou bytes fictícios apenas na pré-checagem**; nenhum ONNX com pesos reais ou mp4 privado entra no repositório/runner.
