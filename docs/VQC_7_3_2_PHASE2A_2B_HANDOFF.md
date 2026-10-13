# VQC 7.3.2 — Handoff Fase 2A/2B: extração densa e contratos de detecção

## Situação e escopo

Implementação **offline e experimental**, sem detecção por rede neural integrada e sem homologação tática. Foram adicionados:

- Gerador determinístico de amostras pré-snap (padrão: 3 segundos, 10 FPS, até 30 JPEGs; teto de segurança: 45).
- Comando de extração local pelo FFmpeg, reutilizando o VideoProcessingService existente.
- Manifesto versionado com snapId, evidenceVersion, analysisRunId, SHA-256 do vídeo e de cada JPEG.
- Contrato Zod para detecções externas de jogadores candidatos (caixas normalizadas e score não calibrado).
- Comando de revisão de detecções que verifica os arquivos JPEG reais, hashes, timestamps e identidade do run.
- Testes sintéticos e testes de ponta a ponta com vídeo efetivamente codificado pelo FFmpeg.

Não modificamos o pacote canônico de 12 frames, as rotas cloud, RawObservations, SnapMaster, QC, agentes, Firestore, GCS ou Game Plan. Nenhum detector YOLOX, RT-DETR ou ByteTrack foi instalado. Nenhuma inferência paga ou upload é realizado pelos novos comandos.

## Extração (PowerShell no diretório do VQC)

Os parâmetros a seguir são **apenas um exemplo de sintaxe**, não descrevem nenhum clipe de treinamento ou HOLDOUT. Substitua IDs e timestamps pelos valores do filme real.

~~~powershell
npm ci
npm run dense:offline -- --source "C:\VQC-media\example.mp4" --out "C:\VQC-media\example-dense-new" --snap-id "SNAP-LOCAL-EXAMPLE" --run-id "RUN-LOCAL-EXAMPLE" --evidence-version 1 --snap 9.17 --clip-start 6.0 --clip-end 12.0 --fps 10 --window 3
~~~

O diretório de saída **não pode existir** previamente. Arquivos MP4/MOV/MKV locais de até 250 MiB. O FPS solicitado não pode ultrapassar o FPS do vídeo original. Janela: 0,5–3 s; frequência: 2–15 FPS inteiros. Só são gerados frames anteriores ao T=0, sem duplicar frames ao chegar ao início do trecho. Menos de três frames disponíveis => falha e nenhuma pasta de saída.

Arquivos gerados: pre_000.jpg, pre_001.jpg ... e dense-manifest.json. Os timestamps representam os **instantes solicitados ao FFmpeg**, não PTS decodificados confirmados. Isso é registrado explicitamente como FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS: não inferir velocidade exata ou tempo de início de motion a partir desses números.

Os hashes SHA-256 registram os bytes reais, mas não provam que o objeto é um jogador. Salve saídas fora do Git e não publique material privado dos times.

## Contrato para futuro detector real

O detector externo produzirá um JSON com esta estrutura; o exemplo contém dados fictícios e incompletos e **não representa observação validada**:

~~~json
{
  "version": "VQC-7.3.2-PLAYER-DETECTIONS-01",
  "source": "EXTERNAL_OFFLINE_DETECTOR",
  "snapId": "SNAP-LOCAL-EXAMPLE",
  "evidenceVersion": 1,
  "analysisRunId": "RUN-LOCAL-EXAMPLE",
  "detectorId": "OFFLINE-DETECTOR",
  "detectorVersion": "0.1",
  "frames": [{
    "frameIndex": 0,
    "frameSha256": "COLE_AQUI_SHA256_REAL_DE_64_CARACTERES",
    "timestampSeconds": 6.17,
    "candidates": [{
      "detectionId": "candidate-0",
      "className": "PERSON_CANDIDATE",
      "box": {"x": 0.22, "y": 0.35, "width": 0.07, "height": 0.21},
      "modelScore": 0.74
    }]
  }]
}
~~~

Um JSON completo terá as entradas para todos os frames. O hash de cada entrada deverá ser exatamente aquele no dense-manifest.json. Coordenadas em 0..1, caixas não podem ultrapassar a imagem, scores não calibrados não viram confiança tática. O validador não transforma detecção de pessoa em identidade ou comprovação de motion.

## Revisão offline de um resultado externo

~~~powershell
npm run detections:review -- "C:\VQC-media\example-dense-new\dense-manifest.json" "C:\VQC-media\example-detections.json"
~~~

Resultado READY_FOR_HUMAN_REVIEW indica **somente** contrato e referência dos frames íntegros. Mesmo se houver zero candidatos, NÃO se comprova ausência de jogador. INCOMPLETE_COVERAGE indica quadros faltando; REJECTED_MISMATCH identifica conflitos de run, SHA-256, timestamps ou IDs. JPEG adulterado é rejeitado antes da revisão.

Todas as saídas permanecem com identityStatus=UNVERIFIED, motionStatus=UNKNOWN, automaticMotionApproval=false, canUseInTacticalAnalysis=false.

## Limites e próximas decisões

- A extração densa NÃO é alimentação automática do rastreador antigo. O pipeline antigo de textura continua isolado e limitado; nenhuma promoção automática a Film Tagger, QC ou estatísticas.
- O estudo dos novos algoritmos não pode utilizar labels de HOLDOUT para ajustar heurísticas. Somente filmes de desenvolvimento com anotação humana.
- O futuro detector precisa ser escolhido após checagem de licença, velocidade real, falsos positivos e recall de jogadores.
- A próxima fase exigirá associação de IDs temporários, revisão humana, compensação de perspectiva, PTS verificados e testes independentes em vídeos reais.
- Os comandos npm run lint, npm test e npm run build devem passar no GitHub e no Antigravity antes de uso, sem confundir aprovação de software com precisão tática em produção.

Nenhum dado é enviado a serviços pagos por estas ferramentas.
