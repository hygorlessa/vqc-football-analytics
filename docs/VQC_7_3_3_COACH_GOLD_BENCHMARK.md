# VQC 7.3.3 — Validação Visual Quantitativa (piloto offline)

## Entregas concluídas

- Interface gráfica local (Python padrão + navegador) para anotação cega, com retângulos nos JPEGs, confirmação explícita de cada frame, ID do revisor, visibilidade, estado da câmera e ID do atleta quando confirmado por humano.
- Gold de desenvolvimento com esquema restritivo, vinculado a snapId, analysisRunId, evidenceVersion, fonte SHA-256 e cada frame SHA-256.
- Avaliador com IoU >= 0.5, TP, FP, FN, precision, recall, F1, IoU médio, falsos negativos por visibilidade e taxas de trocas de ID em frames consecutivos de atletas confirmados.
- Relatório JSON com hashes dos três documentos de entrada e CSV por frame compatível com Excel.
- Pipeline local que não grava Firestore, não envia dados ao Vertex, não altera os agentes ou o HOLDOUT e não exige download de pesos.

**Os testes de CI usam imagens/vídeos sintéticos. Nenhuma precisão em filmes reais está comprovada até um treinador marcar um clipe real de DESENVOLVIMENTO.**

## Protocolo sem vazamento

1. Separe o conjunto de DESENVOLVIMENTO do de TESTE RESERVADO por partida, câmera, equipe e vídeo. Jamais usar o HOLDOUT como desenvolvimento.
2. Confirme T=0 manualmente; timestamps extraídos por seek FFmpeg são solicitados, não PTS decodificados exatos.
3. O treinador anota antes de visualizar caixas de detector para não contaminar gold por predições.
4. Confirme todos os quadros, inclusive os vazios. Anote pessoas visíveis de ambas as equipes. Use identidade UNKNOWN quando não puder assegurar ser o mesmo atleta.
5. Para métricas confiáveis, faça revisão dupla e registre discordâncias. Comece com piloto de 3-5 frames, depois aumente para diferentes equipes e câmeras.

## Comandos PowerShell / Antigravity

Trabalhe dentro do VQC atualizado, com dados fora do repositório. Os caminhos, IDs e tempos a seguir são apenas exemplos fictícios; substitua por valores reais do vídeo local.

### 1. Extrair sequência curta para piloto

~~~powershell
npm run dense:offline -- --source "C:\VQC-media\dev-clip.mp4" --out "C:\VQC-media\dev-dense-new" --snap-id "SNAP-DEV-001" --run-id "RUN-DEV-001" --evidence-version 1 --snap 9.17 --clip-start 6 --clip-end 12 --fps 5 --window 0.6
~~~

A pasta de saída deve ser nova e o vídeo original precisa conter os tempos informados. Para avaliação completa, ampliar para 10 FPS, até três segundos anteriores ao snap.

### 2. Fazer GOLD humano antes de ver as predições

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/annotate-players-offline.py --manifest "C:\VQC-media\dev-dense-new\dense-manifest.json" --out "C:\VQC-media\dev-gold-new.json"
~~~

A interface abrirá em http://127.0.0.1 em porta aleatória. Arraste caixas sobre cada jogador. Indique visibilidade e câmera; só preencha athleteId quando o mesmo atleta tiver sido realmente confirmado. Confirme todos os frames, informe o revisor e salve o JSON. O arquivo deve ser novo. Encerre o servidor com Ctrl+C depois de salvar.

#### Novidade: replicar caixas se o alinhamento permanecer estático

Para o piloto de 10 frames de Wide - Clip 001.mp4, **não precisa desenhar todas as posições dez vezes** quando os jogadores permanecem no mesmo lugar e a câmera está parada:

1. Anote manualmente um frame de referência, marque câmera como **STATIC** e clique em **Confirmar revisão deste quadro**.
2. Clique em **Replicar caixas para os demais frames vazios** e confirme a operação. A posição, o tamanho e o **ID de atleta existente** em cada retângulo são copiados como **rascunhos não confirmados** para os frames elegíveis. Frames previamente anotados/revisados e marcados como PAN, ZOOM ou CUT não são sobrescritos.
3. Abra **cada frame** replicado. As caixas aparecem **laranjas tracejadas** até a verificação. Confira os jogadores na imagem real e, se houve pequena movimentação, câmera diferente ou outra divergência, utilize **Excluir e redesenhar** para aquela caixa. Não mantenha cópias de geometria inadequada.
4. Indique câmera STATIC **se isso for verdade no frame atual**. Marque **Conferi visualmente TODAS as caixas copiadas neste frame** depois de rever posição/pessoas/câmera. Se houver IDs copiados, marque também **Conferi individualmente os IDs copiados neste frame** somente depois de verificar que continuam sendo **os mesmos atletas**. Então clique em **Confirmar revisão deste quadro**. Repita para cada frame pendente.
5. IDs pessoais **acompanham as caixas automaticamente**, mas entram com confiança de identidade UNKNOWN no rascunho. Você pode corrigir ou apagar o ID em qualquer frame sem alterar os demais. Se não for possível confirmar que é o mesmo atleta, deixe o ID vazio. Só depois das duas confirmações individuais o exportado será COACH_CONFIRMED para IDs não vazios. A ferramenta não afirma "motion NONE" ao copiar.

A operação gera a marca interna COPIED_PENDING_REVIEW, impedindo exportação antes da validação individual. Mesmo com ID preenchido na tela, o rascunho conserva identityConfidence UNKNOWN até a conferência humana do **mesmo atleta** naquele frame. Após aprovação de geometria e, quando houver ID, identidade, a caixa recebe COPIED_VERIFIED e referência do frame de origem, passando a COACH_CONFIRMED somente para ID validado. O GOLD antigo sem esse campo continua compatível. O relatório indica quantas caixas foram desenhadas manualmente e quantas foram copiadas **e verificadas**; IDs copiados sem confirmação não entram no benchmark.

**Atenção:** ausência de motion ofensivo não garante que todos os jogadores nem a câmera estejam perfeitamente estáticos. Se o campo panoramiza ou há deslocamento visível, marque a câmera adequadamente e faça a anotação independente nesse frame. Replicar caixas é uma ferramenta de produtividade, não evidência tática de motion ausente.

A ferramenta não usa bibliotecas remotas, limita o servidor a localhost, impede caminhos de arquivos fora do diretório e valida os SHA-256 dos JPEGs antes de abrir e salvar. POST exige token interno de sessão e origem local.

### 3. Detectar (baseline real HOG)

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/detect-players-offline.py --manifest "C:\VQC-media\dev-dense-new\dense-manifest.json" --out "C:\VQC-media\dev-hog-new.json" --backend hog
~~~

O HOG é baseline de funcionamento, com desempenho provavelmente insatisfatório em All-22. A ausência de caixas não prova ausência de jogadores. YOLOX ONNX continua opcional mediante modelo local, legalmente licenciado e compatível; ver docs/VQC_7_3_2_PHASE2C_LOCAL_DETECTOR.md.

### 4. Gerar avaliação e CSV

~~~powershell
npm run benchmark:visual:offline -- "C:\VQC-media\dev-dense-new\dense-manifest.json" "C:\VQC-media\dev-gold-new.json" "C:\VQC-media\dev-hog-new.json" "C:\VQC-media\dev-benchmark-new.json" --csv "C:\VQC-media\dev-benchmark-new.csv"
~~~

Saídas JSON e CSV devem ter nomes novos. Se manifesto, imagens JPEG reais, gold e detecções não corresponderem ao mesmo run ou seus hashes/timestamps, a avaliação é bloqueada.

## Como interpretar

- TP: caixa detectada pareada com caixa humana com IoU >= 0.5.
- FP: candidato sem par. FN: caixa humana não encontrada.
- Precision = TP/(TP+FP); recall = TP/(TP+FN); F1 harmônica.
- Quando uma métrica não tem denominador, resultado null: nunca pressupor 100%.
- IoU médio só considera detecções pareadas, não prova identidade.
- Troca de ID conta apenas quando o MESMO atleta possui identidade humana confirmada em dois frames consecutivos e ambos têm detecção associada.
- A taxa de troca de ID pode parecer artificialmente boa se muitos jogadores não foram detectados. Sempre relatar número de pares comparáveis e oportunidades não pareadas.
- O benchmark NÃO mede precisão de Jet, Orbit, Shift, homografia de câmera, número de uniforme nem velocidade baseada em PTS verdadeiro. Motion continua NOT_EVALUATED.

## Validação e limites

~~~powershell
npm run lint
npm test
npm run build
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" -m unittest discover -s tests -p "test_offline_*.py" -v
~~~

Os testes demonstram integridade de software, não desempenho esportivo em filmes reais. O próximo passo, após anotação de múltiplos clipes de desenvolvimento, será comparar o YOLOX ONNX validado e o HOG, estratificar por câmera, iluminação e oclusão, depois congelar critérios para teste independente.
