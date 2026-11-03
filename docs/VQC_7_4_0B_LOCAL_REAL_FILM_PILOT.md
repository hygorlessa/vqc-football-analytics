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

## Modelo oficial com checksum fixado, sem guardar pesos no Git

A Megvii distribui o ONNX YOLOX-S 0.1.1rc0 (35.858.002 bytes) em sua release oficial. O SHA-256 exato, confirmado em duas fontes públicas adicionais, é:

```text
c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063
```

- Release Megvii: https://github.com/Megvii-BaseDetection/YOLOX/releases/tag/0.1.1rc0
- Fonte independente (Git LFS SHA): https://huggingface.co/hr16/yolox-onnx/blob/main/yolox_s.onnx
- Inventário secundário: https://github.com/guojin-yan/TensorRT-CSharp-API/blob/TensorRtSharp4.0/samples/assets/demo-model-inventory.json
- O código upstream é Apache-2.0. O operador deve revisar o uso/licença de pesos e fontes antes de afirmar `-ModelLicenseReviewed`.

Em uma estação Windows confiável com acesso HTTPS, depois de obter esta branch do VQC e revisar o script, preparar **apenas** o ONNX privado com:

~~~powershell
.\scripts\prepare-yolox-s-official.ps1
~~~

O preparador baixa do endereço oficial, valida **tamanho e SHA-256 fixos antes de mover o arquivo ao destino** e rejeita um destino já existente com hash divergente. Salva em `%USERPROFILE%\VQC-models\yolox_s-0.1.1rc0.onnx` (fora do Git). Não acessa filmes, GOLD, Firestore ou Vertex. Nenhum download é feito automaticamente em CI ou no runner remoto.

**Cabeçalho do modelo:** a demonstração ONNX oficial usa `demo_postprocess`, portanto o ONNX pré-gerado da release deve ser tratado como `--yolox-head raw`. O runner VQC 7.4.0-B passou a usar `raw` como padrão para esta primeira comparação. O formato de exportações diferentes precisa ser avaliado antes de mudar esse parâmetro.

## Primeiro piloto de campo em Windows (um clipe)

O operador deve ter os três arquivos **da mesma versão e hash de mídia**: (1) vídeo original autorizado; (2) `dense-manifest.json` e seus JPEGs físicos; (3) `coach-gold.json` revisado frame a frame em DEVELOPMENT. Não basta que arquivos tenham nomes iguais. O executador `vqc-7-4-pilot.ps1` **exige** o vídeo original e confere SHA-256 físico contra o manifesto, além de verificar o ONNX.

~~~powershell
# Pastas ilustrativas — substitua apenas pelos caminhos reais do DEVELOPMENT.
$manifest = "C:\VQC-private\development\clip01\dense-manifest.json"
$gold = "C:\VQC-private\development\clip01\coach-gold.json"
$video = "C:\VQC-private\videos\clip01.mp4"
$out = "C:\VQC-private\pilot-results\clip01-hog-vs-yolox-new"

# 1) Somente preflight: não processa pessoas nem cria resultados.
.\scripts\vqc-7-4-pilot.ps1 -Manifest $manifest -CoachGold $gold -SourceVideo $video -OutputDir $out -ModelLicenseReviewed

# 2) Somente depois de um PREFLIGHT_READY, se o caminho ainda for novo:
.\scripts\vqc-7-4-pilot.ps1 -Manifest $manifest -CoachGold $gold -SourceVideo $video -OutputDir $out -ModelLicenseReviewed -Execute
~~~

A confirmação de licença é uma declaração **manual e explícita** do operador, nunca inferida pelo script. O relatório final permanece `COMPLETED_DEVELOPMENT_PILOT_NOT_CERTIFIED`; acertos do detector não comprovam atribuição de time, formação ou motion. O script PowerShell exige teste na estação Windows (CI Linux não o executa).

**Atenção à proveniência:** clipes recuperados da biblioteca podem ter nome igual ao registro DEVELOPMENT histórico mas bytes/SHA distintos. O novo `--source-video` bloqueia essa associação indevida. Se usar a CLI Python diretamente sem vídeo original, `sourceMediaVerifiedAgainstManifest=false` aparecerá na pré-checagem; esse caso não equivale a validar o material original.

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
$expectedModelSha = "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063"
$output = "C:\VQC-private\pilot-results\clip01-hog-vs-yolox-new"

& $py scripts/run-paired-detector-pilot-offline.py `
  --manifest $manifest `
  --coach-gold $gold `
  --model $model `
  --model-sha256 $expectedModelSha `
  --model-license-reviewed `
  --output-dir $output `
  --yolox-head raw `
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
