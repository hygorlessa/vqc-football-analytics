# VQC 7.3.4-C — Supervisor multiatleta experimental

## Estado e fronteira de evidência

O supervisor V1 foi executado em DEVELOPMENT e permanece preservado para reprodução
dos benchmarks históricos. A política V2 descrita abaixo está implementada e testada
com fixtures sintéticas, mas **ainda não foi avaliada em filmagem real nem comparada
contra GOLD**. O componente é offline, não gera rótulos táticos e não grava em Film
Tagger, QC, Firestore, Tendency ou Game Plan.

## Fluxo isolado

~~~text
manifesto + COACH GOLD frame 0
  -> anotador humano local (imagem + caixas/IDs humanos, sem previsões)
  -> VQC-7.3.4-TRACKING-INITIAL-POINTS-01
  -> inicialização semântica VQC-7.3.4-TRACKING-INITIALIZATION-02
       |-> TrackerMIL cego aos labels posteriores
       |-> Optical Flow ROI cego aos labels posteriores
       |-> baselines/referência histórica
       \-> supervisor MIL + Flow
              |-> VQC-7.3.4-MULTIATHLETE-SUPERVISOR-01 (replay histórico)
              \-> VQC-7.3.4-MULTIATHLETE-SUPERVISOR-02 (novos runs)
                    -> avaliador separado lê Trajectory GOLD
~~~

O supervisor recebe arquivos de predição completos, não o GOLD. As trajetórias MIL e
Flow permanecem arquivos independentes e são vinculadas por SHA-256. O avaliador só
aceita um supervisor quando os dois arquivos de entrada também estão presentes para
auditoria.

## Contratos

- `VQC-7.3.4-TRACKING-INITIAL-POINTS-01`: 22 pontos manuais, dentro das caixas do
  frame 0, com `MANUAL_CLICK`, `HUMAN_CONFIRMED`, revisor, timestamps e hashes.
- `VQC-7.3.4-TRACKING-INITIALIZATION-02`: caixas e IDs originais mais os 22 pontos,
  hash do sidecar e status `HUMAN_CONFIRMED_22_OF_22`.
- `VQC-7.3.4-MULTIATHLETE-SUPERVISOR-01`: contrato histórico, preservado para replay
  byte-equivalente dos benchmarks existentes.
- `VQC-7.3.4-MULTIATHLETE-SUPERVISOR-02`: política de risco V2, configuração
  `VQC-7.3.4-SUPERVISOR-CONFIG-02`, vetor de inferência versionado, decisão por
  atleta/frame, guardrails acionados e `identityCertified: false`.
- `VQC-7.3.4-TRACKING-BENCHMARK-02`: relatório com a inicialização semântica,
  conjunto comum de oportunidades, cobertura separada e diagnóstico do supervisor.

## Política de risco V2 congelada

Novos runs usam guardrails booleanos ordenados, sem score aprendido, pesos, curva ROC
ou threshold escolhido contra o GOLD. Os valores 0,75 e 0,50 do guard de âncora
reutilizam os ratios já congelados em `TRACKING-CONFIG-01`, anteriores ao diagnóstico
pós-GOLD. Isso evita transformar o erro humano posterior em feature de inferência.

| Proteção | Valor congelado | Interpretação |
| --- | ---: | --- |
| Discordância MIL/Flow | 0,35 diagonal inicial | Acima disso, `UNCERTAIN` |
| Salto estabilizado do MIL | 0,75 diagonal inicial | Acima disso, `UNCERTAIN` |
| IoU entre caixas MIL de IDs distintos | 0,65 | Acima disso, colisão suspeita |
| Proximidade para cruzamento | 0,50 diagonal inicial | Apenas sinal conservador |
| Distância mínima à própria âncora | 0,50 diagonal inicial | Habilita diagnóstico de âncora, não prova troca |
| Razão outra âncora/própria | 0,75 | Ambos os backends perto da mesma outra âncora viram `UNCERTAIN` |
| Flow indisponível | não aceitar automaticamente | MIL vira `UNCERTAIN`, preservando cobertura separada |

Esses valores são guardrails de engenharia, não limiares esportivos validados. O
diagnóstico de âncora usa somente frame 0, transformações de câmera e predições MIL/
Flow. Ele não recebe centros, visibilidade, erro, identidade ou decisões humanas de
frames posteriores. Concordância nunca certifica identidade.

O retorno após perda, oclusão ou abstenção possui estado explícito:

1. `WAITING_FOR_TRACKED_CANDIDATE` enquanto não existe candidato MIL observável;
2. `PENDING_HUMAN_REVIEW` no primeiro candidato e nos seguintes;
3. sem uma entrada humana externa versionada, o supervisor não libera a identidade e
   continua emitindo `UNCERTAIN`.

A V2 não implementa uma entrada de revisão humana, pois isso mudaria o protocolo de
benchmark cego. Uma futura operação human-in-the-loop exigirá contrato e avaliação
separados.

### Campos permitidos e proibidos

| Camada | Permitido na política | Proibido na política |
| --- | --- | --- |
| Inicialização | IDs e `TORSO_CENTER` humanos somente do frame 0, hashes e caixas iniciais | Anotações humanas posteriores |
| Predições | estados, pontos, caixas, câmera, discordância, continuidade, overlap e cruzamento | NCE contra GOLD, IoU humano, `identitySwitchSuspicion` pós-GOLD |
| Saída | estado, flags, vetor de risco e abstenção | identidade certificada, motion/shift ou aprovação tática |

## Marcação humana do frame 0

Usar caminhos DEVELOPMENT autorizados e novos fora do Git. O diretório abaixo
é somente um placeholder sintético:

~~~powershell
$root = "C:\VQC-private\development\synthetic-pilot"
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/annotate-tracking-initial-points-offline.py `
  --manifest "$root\frames\dense-manifest.json" `
  --coach-gold "$root\coach-gold.json" `
  --out "$root\tracking-initial-points-new.json"
~~~

Na interface, clicar o centro do tronco e confirmar separadamente cada atleta. Salvar
rascunho não permite exportar um sidecar incompleto. Alterar um ponto confirmado o
torna pendente novamente. Nenhum HOG, MIL, Flow, YOLO ou trajetória é exibido.

Depois da confirmação humana:

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" scripts/prepare-trajectory-tracking-initialization.py `
  --manifest "$root\frames\dense-manifest.json" `
  --coach-gold "$root\coach-gold.json" `
  --initial-points "$root\tracking-initial-points-new.json" `
  --out "$root\tracking-initialization-new.json"
~~~

## Execução reproduzível futura

Para cada repetição, executar MIL e Flow com o mesmo seed e a mesma inicialização,
depois o supervisor. Exemplo para repetição 1:

~~~powershell
$python = "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe"
$root = "C:\VQC-private\development\synthetic-pilot"
& $python scripts/run-trajectory-trackers-offline.py --manifest "$root\frames\dense-manifest.json" --initialization "$root\tracking-initialization-new.json" --algorithm mil --repetition 1 --seed 73401 --out "$root\tracking-mil-r01.json"
& $python scripts/run-trajectory-trackers-offline.py --manifest "$root\frames\dense-manifest.json" --initialization "$root\tracking-initialization-new.json" --algorithm optical_flow_roi --repetition 1 --seed 73401 --out "$root\tracking-flow-r01.json"
& $python scripts/supervise-multiathlete-tracking-offline.py --manifest "$root\frames\dense-manifest.json" --initialization "$root\tracking-initialization-new.json" --primary "$root\tracking-mil-r01.json" --verifier "$root\tracking-flow-r01.json" --policy-version VQC-7.3.4-SUPERVISOR-CONFIG-02 --out "$root\tracking-supervisor-v2-r01.json"
~~~

Repetir com novos arquivos para `r02`/seed `73402` e `r03`/seed `73403`. Executar
também `fixed_camera` com os mesmos seeds. Template Matching permanece referência
histórica, mas pode ser reexecutado com a inicialização semântica sem entrar na fusão.
O argumento `--policy-version VQC-7.3.4-SUPERVISOR-CONFIG-01` existe somente para
replay auditável da V1; não misturar V1 e V2 no mesmo agregado.

A seleção da política é obrigatória na API Python e na CLI. Comparações V1/V2
devem reutilizar exatamente os mesmos hashes congelados de MIL e Flow e publicar
cobertura/abstenção separadamente. Um replay pareado demonstra diferenças de
decisão; sem avaliação independente, não demonstra ganho de acurácia.

O avaliador recebe todas as predições somente depois de concluídas:

~~~powershell
& $python scripts/evaluate-trajectory-tracking-offline.py `
  --manifest "$privateRoot\development-manifest.json" `
  --coach-gold "$privateRoot\coach-gold.json" `
  --trajectory-gold "$privateRoot\trajectory-gold.json" `
  --initialization "$privateRoot\tracking-initialization.json" `
  --predictions <MIL_FLOW_SUPERVISOR_FIXED_CAMERA_E_TEMPLATE_JSONS> `
  --out-json "$privateRoot\trajectory-supervisor-benchmark.json" `
  --out-csv "$privateRoot\trajectory-supervisor-benchmark.csv" `
  --assets-dir "$privateRoot\trajectory-supervisor-benchmark-assets"
~~~

O relatório separa cobertura das métricas de erro, calcula a interseção comum de
oportunidades válidas e produz `error-vs-coverage.png`. Três repetições do mesmo clipe
medem variabilidade de execução, não constituem três amostras esportivas.

## Limitações conhecidas

- Um único snap não permite alegar generalização.
- O MIL não fornece qualidade calibrada; o supervisor usa continuidade e conflitos,
  não uma probabilidade de identidade.
- Dois backends ainda podem concordar no mesmo objeto errado quando o erro não aponta
  para uma âncora inicial concorrente; não há aparência nem ReID.
- Overlap e cruzamento são sinais conservadores e podem gerar falso `UNCERTAIN`.
- O guard de âncora pode confundir deslocamento legítimo longo com ambiguidade; por
  isso produz abstenção, nunca correção automática.
- Recuperação exige revisão humana externa; não há liberação automática nem ReID.
- O piloto termina antes de T=0 e não classifica motion ou shift.

Próximo gate: congelar os hashes da V2 e executar uma comparação prospectiva em
DEVELOPMENT que não tenha sido usada para escolher esta política. Publicar cobertura,
abstenções e erros separadamente, sem ajustar os valores após abrir o GOLD. HOLDOUT
continua fora do desenvolvimento.
