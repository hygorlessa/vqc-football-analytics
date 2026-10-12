# VQC 7.3 — Benchmark Center e preparação multimodal do vídeo

## Contexto por clipe, antes do upload

Em Games & Film, escolha cada arquivo. Antes de iniciar o envio GCS, selecione:
- Wide, Endzone, All-22 ou TV;
- cor do uniforme do ataque;
- cor do uniforme da defesa.

A configuração é individual por arquivo, não por jogo. Defina UNKNOWN conscientemente quando não for possível distinguir o uniforme. Em um clipe com troca de posse, as cores indicadas podem deixar de ser corretas: a IA deve conferir o vídeo jogada a jogada.

O servidor valida os valores contra enums (sem campos arbitrários), persiste `filmIngestContext` no registro do clipe no Firestore e transfere a informação ao snap associado; `filmAngle` recebe o equivalente legado (Wide -> SIDELINE, Endzone -> ENDZONE, All-22 -> ALL-22 / SIDELINE, TV -> BROADCAST).

Os quatro agentes recebem a orientação como declaração humana **não verificada**. O reconhecimento de uniforme ainda depende do vídeo; isso não equivale a segmentação automatizada de pixels nem garante melhora na acurácia.

Clipes legados continuam utilizáveis com contexto desconhecido. Se um snap for criado explicitamente com `clipId`, o backend verifica a propriedade e associação ao jogo antes de herdar o contexto.

## Benchmark Center

Nova aba no menu esquerdo. Busca somente registros do usuário autenticado e não chama o Vertex AI.

Cada caso requer uma referência humana única, com T=0 e versão das evidências atuais, obtida no QC Validator. Valores conflitantes ou desatualizados são excluídos do escore.

O comparador lê as **saídas estruturadas originais** das execuções e classifica por agente: MATCH, MISMATCH, INDETERMINATE, INTERNAL_CONFLICT ou NOT_AVAILABLE. Exibe contagens e, com pelo menos 5 casos efetivamente pontuáveis, taxa descritiva de concordância. Casos não concluídos não entram no denominador de acertos, mas reduzem cobertura.

Casos de **desenvolvimento** (por exemplo, Locomotiva S001, utilizado para revisar os prompts) NÃO são exemplos independentes. Referências antigas sem rótulo de partição são automaticamente DEVELOPMENT. Um **holdout** exige vídeos que não orientaram mudanças de prompt. Mesmo o holdout não constitui prova de acurácia sem amostra representativa e adjudicação das referências.

A comparação histórica por versão é retrospectiva. As coortes entre versões podem ser diferentes: NÃO interpretar diferenças percentuais como ganho causal sem pareamento em um mesmo conjunto de vídeos.

O benchmark não modifica o QC, o peso estatístico, o gameplan, a biblioteca externa, os rótulos táticos nem pesos de modelos. O armazenamento de referências humanas permanece append-only.

## Testes locais

Com a branch de revisão atualizada e sem modificações locais pendentes:

```powershell
npm ci
npm run lint
npm test
npm run build
npm run dev
```

Verificações manuais:
1. Criar fila de dois clipes com ângulos diferentes. O upload não deve começar sem três seleções para cada clipe.
2. Tentar cores iguais não desconhecidas ou um ângulo inválido: devem ser rejeitados no cliente e no servidor.
3. Conferir `filmIngestContext` no clip e no snap após upload, sem fabricar personnel/formation.
4. Abrir Film Room e verificar o cabeçalho de cores e ângulo.
5. Abrir Benchmark Center; filtrar por adversário e examinar DEVELOPMENT e HOLDOUT separadamente.
6. Confirmar que S001 aparece apenas como DEVELOPMENT, caso única referência humana registrada.
7. Confirmar que QC CONTESTED, analyticsWeight 0 e observações antigas permanecem intocados.

Não executar Run Full 4-Agent Audit automaticamente durante essa validação. Análises novas geram custos de Vertex AI e devem ser autorizadas pelo treinador.
