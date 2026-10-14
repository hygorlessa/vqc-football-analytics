---
name: vqc-visual-benchmark
description: "Use para executar auditoria offline de detecção de jogadores, anotação GOLD de treinador, IoU, precisão, recall, F1 e ID switches sem tocar no conjunto HOLDOUT."
---

# VQC Visual Benchmark — avaliação humana contra detector

Leia AGENTS.md, docs/VQC_7_3_3_COACH_GOLD_BENCHMARK.md, docs/VQC_7_3_2_PHASE2C_LOCAL_DETECTOR.md e os contratos de server/analytics/visualBenchmark.ts.

## Antes do processamento

- Confirmar direitos de uso, classificação DEVELOPMENT, origem do vídeo, instante real T=0 e isolamento do HOLDOUT. Se a classificação de dataset for incerta, não prossiga.
- Manter vídeo, JPEGs, GOLD, pesos e relatórios **fora da pasta versionada** e sem upload.
- Blindagem: treinador conclui GOLD antes de visualizar saídas do detector. Nunca gerar GOLD automático a partir das previsões.
- As caixas copiadas de alinhamento estático **sempre** exigem revisão por frame; câmera PAN/ZOOM/CUT impede cópia aprovada.

## Pipeline reproduzível

1. Examinar scripts/extract-dense-pre-snap.ts e parâmetros locais; escolher fps 2–15, janela 0,5–3 segundos, até 45 frames e diretório novo.
2. Extrair e revisar manifesto dense-manifest.json: snapId, analysisRunId, evidenceVersion, SHA-256 e cronologia. Instantes FFmpeg são SEEK solicitado, não PTS decodificado.
3. Iniciar o anotador **local**:

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/annotate-players-offline.py --manifest "CAMINHO\dense-manifest.json" --out "CAMINHO\coach-gold-novo.json"
~~~

4. O técnico anota cada pessoa e confirma todos os quadros, inclusive vazios; IDs de atleta só se houver confirmação independente. O modo de cópia replica apenas geometria e deixa cada frame pendente.
5. Executar HOG baseline; usar YOLOX ONNX só com pesos locais/licenciados e formato comprovadamente compatível:

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/detect-players-offline.py --manifest "CAMINHO\dense-manifest.json" --out "CAMINHO\detector-novo.json" --backend hog
~~~

6. Validar detecções e gerar métricas sem promoção para o VQC online:

~~~powershell
npm run detections:review -- "CAMINHO\dense-manifest.json" "CAMINHO\detector-novo.json"
npm run benchmark:visual:offline -- "CAMINHO\dense-manifest.json" "CAMINHO\coach-gold-novo.json" "CAMINHO\detector-novo.json" "CAMINHO\benchmark-novo.json" --csv "CAMINHO\frames-novo.csv"
npm run tracks:offline -- "CAMINHO\dense-manifest.json" "CAMINHO\detector-novo.json" "CAMINHO\tracklets-novos.json"
~~~

7. Não sobrescrever saída já existente; refazer o run em novos paths/IDs quando necessário.

## Interpretação

- IoU >= 0,5 faz pareamento de caixas; reportar TP/FP/FN, precisão, recall, F1, IoU médio, cobertura e número de quadros.
- Taxa de ID switches: só pares consecutivos, anotação humana de mesma identidade e detecções pareadas. Sempre mostrar comparablePairs e unmatchedOpportunities para não mascarar fragmentação.
- Separar manual versus COPIED_VERIFIED; não contar rascunhos como GOLD.
- Não inferir motion ausente, Motion Jet/Orbit, posição tática, jersey number ou sucesso de jogada a partir de caixas.
- Uma amostra de 10 frames de um único snap é **piloto**, não demonstra precisão geral. Não declarar homologação sem múltiplas partidas, ângulos, revisão independente e avaliação de conjunto reservado não contaminado.

## Artefatos de saída

Fornecer paths locais (não subir mídia), IDs/hashes do run, versão de detector, métricas por frame, violações de integridade, análise de falhas por câmera/oclusão e próximos testes de desenvolvimento.
