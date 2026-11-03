# VQC 7.3.4-E — Infraestrutura multiclipes

Status: infraestrutura local experimental. Nenhum resultado deste fluxo autoriza uso tático automático.

## Escopo e fronteiras

Os contratos `VQC-7.3.4-MULTICLIP-DATASET-01` e
`VQC-7.3.4-TRACKING-CLIP-ANCHOR-01` separam registro, anotação humana,
inferência e avaliação. O runner recebe somente manifesto, pixels, âncoras do Frame 0 e
configuração congelada. As trajetórias humanas posteriores são lidas exclusivamente pelo
avaliador. Nenhum script deste ciclo seleciona clipes reais, baixa modelos, acessa HOLDOUT,
chama nuvem ou publica artefatos.

Não existe registro preenchido com vídeos reais no repositório. Origem e autorização não
podem ser inferidas: devem ser comprovadas antes de criar cada entrada. Clipes da mesma
sessão ou do mesmo `correlationGroupId` não constituem amostras independentes.

## Registro e congelamento

O registro contém:

- hashes e tamanho do vídeo, sessão, jogo/câmera quando conhecidos, origem e autorização;
- limites temporais, instante do snap e semântica de timestamps;
- estratificação humana anterior a resultados de trackers;
- configuração de extração, hashes do manifesto e conjunto de frames;
- elegibilidade, completude, split e grupo de correlação;
- atribuição de splits congelada por SHA-256 canônico;
- versões e hashes congelados da política, thresholds e configuração de tracking.

Os splits válidos são `HISTORICAL_PILOT`, `POLICY_DEVELOPMENT` e
`SEALED_DEVELOPMENT_EVALUATION`. Uma sessão ou grupo correlacionado não pode atravessar
splits. O hash da atribuição é calculado e validado por:

```powershell
python scripts/validate-multiclip-tracking-dataset-offline.py assignment-hash `
  --dataset C:\caminho\dataset-registry.json

python scripts/validate-multiclip-tracking-dataset-offline.py validate `
  --dataset C:\caminho\dataset-registry.json

python scripts/validate-multiclip-tracking-dataset-offline.py validate `
  --dataset C:\caminho\dataset-registry.json `
  --anchor C:\caminho\clip-anchor.json --clip-id clip-id `
  --ledger C:\caminho\access-ledger.json --actor revisor-local
```

## Proteção do conjunto selado

Anotação cega pode ser registrada antes da abertura, mas inferência, avaliação e agregação
do split selado exigem uma autorização explícita, temporalmente válida e vinculada aos
hashes congelados. Toda tentativa produz um evento encadeado por hash em um ledger local.
Solicitar retuning após acesso ao resultado registra
`CONTAMINATED_FOR_TUNING`; esse estado não pode voltar a ser independente.

O ledger é uma trilha local de auditoria, não uma assinatura digital e não substitui controle
de acesso do sistema operacional. A autorização de abertura deve ser criada e aprovada fora
deste fluxo; o projeto não cria autorizações automaticamente.

### Modelo de ameaça local F1

Os leitores multiclipes falham fechados para caminhos fora da raiz aprovada, componentes
symlink/junction/reparse, arquivos com mais de um hardlink e substituições detectáveis entre
inspeção, abertura e leitura. O arquivo é aberto uma única vez por descritor; identidade,
tamanho e tempo de modificação são comparados antes e depois da leitura. Frames são
confinados ao diretório do manifesto e comparados ao SHA-256 registrado. O registry é lido e
o split é autorizado antes de abrir inicialização, manifesto, pixels, previsões, GOLD ou
relatórios de um fluxo multiclipes. Saídas novas também rejeitam pais reparse e criação por
alias conhecido.

Essas barreiras protegem contra erros, traversal e aliases locais comuns; **não constituem
isolamento absoluto do sistema operacional**. Um operador com acesso direto ao filesystem,
permissão para alterar o processo, kernel, ACLs ou os próprios scripts pode copiar bytes,
substituir arquivos em uma corrida não observada ou contornar a aplicação. Uma cópia byte a
byte em outro inode só pode ser correlacionada após leitura/hash autorizados. O ledger não é
assinatura nem armazenamento imutável. Para avaliação selada real, combinar estes gates com
conta/ACL dedicada, diretório sem permissão para DEVELOPMENT, processo revisor separado e
autorização de abertura de uso único.

## Âncora humana unificada

O anotador mostra apenas o primeiro JPEG. Não apresenta HOG, MIL, Flow, YOLO, trajetórias
ou resultados. Cada um dos 22 registros exige ID humano, caixa, clique `TORSO_CENTER`,
visibilidade e confirmação individual. Incerteza pode ser salva no rascunho, mas bloqueia a
exportação final. Equipe e posição nunca são inferidas a partir do ID.

```powershell
python scripts/annotate-tracking-clip-anchor-offline.py `
  --dataset-registry C:\caminho\dataset-registry.json `
  --clip-id clip-id `
  --manifest C:\caminho\frames\dense-manifest.json `
  --draft C:\caminho\clip-anchor.draft.json `
  --out C:\caminho\clip-anchor.json `
  --access-ledger C:\caminho\access-ledger.json `
  --actor identificador-humano
```

O rascunho é salvo de forma atômica e validado contra os hashes do registro, manifesto,
Frame 0 e anotador ao retomar. O arquivo final deve ser um caminho novo.

## Fluxo reprodutível

1. Preparar a inicialização semântica a partir da âncora:

```powershell
python scripts/prepare-trajectory-tracking-initialization.py `
  --manifest C:\caminho\frames\dense-manifest.json `
  --clip-anchor C:\caminho\clip-anchor.json `
  --dataset-registry C:\caminho\dataset-registry.json `
  --clip-id clip-id `
  --access-ledger C:\caminho\access-ledger.json `
  --actor executor-local `
  --out C:\caminho\tracking-initialization.json
```

2. Executar cada algoritmo e repetição. Para multiclipes, registro, ledger e ator são
obrigatórios. Acrescente `--unseal-authorization` somente no protocolo de abertura selada:

```powershell
python scripts/run-trajectory-trackers-offline.py `
  --manifest C:\caminho\frames\dense-manifest.json `
  --initialization C:\caminho\tracking-initialization.json `
  --algorithm fixed_camera --repetition 1 --seed 734 `
  --dataset-registry C:\caminho\dataset-registry.json --clip-id clip-id `
  --access-ledger C:\caminho\access-ledger.json `
  --actor executor-local `
  --out C:\caminho\prediction.json
```

3. Produzir o GOLD de trajetória `VQC-7.3.4-TRAJECTORY-GOLD-02` em sessão humana
separada. O Frame 0 vem da âncora; frames posteriores permanecem vazios até observação e
confirmação humanas:

```powershell
python scripts/annotate-trajectories-offline.py `
  --manifest C:\caminho\frames\dense-manifest.json `
  --source-anchor C:\caminho\clip-anchor.json `
  --dataset-registry C:\caminho\dataset-registry.json --clip-id clip-id `
  --access-ledger C:\caminho\access-ledger.json `
  --actor anotador-humano `
  --out C:\caminho\trajectory-gold.json
```

4. Avaliar. Somente esta etapa lê simultaneamente previsões e trajetórias posteriores:

```powershell
python scripts/evaluate-trajectory-tracking-offline.py `
  --manifest C:\caminho\frames\dense-manifest.json `
  --clip-anchor C:\caminho\clip-anchor.json `
  --dataset-registry C:\caminho\dataset-registry.json --clip-id clip-id `
  --access-ledger C:\caminho\access-ledger.json --actor avaliador-local `
  --trajectory-gold C:\caminho\trajectory-gold.json `
  --initialization C:\caminho\tracking-initialization.json `
  --predictions C:\caminho\prediction.json `
  --out-json C:\relatorios\benchmark.json `
  --out-csv C:\relatorios\benchmark.csv `
  --assets-dir C:\relatorios\benchmark-assets
```

5. Agregar relatórios de um único split:

```powershell
python scripts/summarize-multiclip-tracking-benchmark-offline.py `
  --dataset C:\caminho\dataset-registry.json `
  --report clip-01=C:\relatorios\clip-01-benchmark.json `
  --report clip-02=C:\relatorios\clip-02-benchmark.json `
  --access-ledger C:\caminho\access-ledger.json --actor avaliador-local `
  --out-json C:\relatorios\multiclip-summary.json `
  --out-csv C:\relatorios\multiclip-summary.csv
```

## Agregação e interpretação

O agregador relata clipe, sessão, câmera, cobertura, abstenção, NCE, erro de deslocamento e
custo. Repetições são colapsadas dentro do clipe; clipes correlacionados são colapsados antes
da sessão; a sessão é a unidade descritiva independente. Com três ou menos sessões não são
emitidos intervalos de confiança precisos.

Curvas risco-cobertura ficam explicitamente indisponíveis até existir um score de risco de
inferência congelado antes de ver os erros. Erro medido pelo GOLD não pode ser reutilizado
para escolher o limiar de abstenção. Nenhum relatório gera motion/shift ou certifica identidade.

## Compatibilidade histórica

Os contratos e comandos históricos do piloto continuam aceitos. As versões multiclipes são
aditivas (`TRACKING-INITIALIZATION-03`, `TRAJECTORY-GOLD-02` e
`MULTICLIP-TRACKING-BENCHMARK-01`). Algoritmos MIL, Optical Flow, template matching e
supervisor não foram alterados; somente as fronteiras de dados, proveniência e acesso foram
estendidas.

## F2 — INTAKE administrativo anterior à inspeção

`VQC-7.3.4-MULTICLIP-INTAKE-01` registra somente caminho autorizado, identidade física,
tamanho, SHA-256, autorização humana, correlação declarada e destinação pretendida. Seu
estado obrigatório é `PENDING_CONTENT_INSPECTION`, sua atribuição é
`PRELIMINARY_NOT_FROZEN` e todos os campos dependentes de conteúdo permanecem `null`.
O INTAKE não é GOLD, dataset canônico, predição, autorização de inferência ou evidência
tática.

O ledger independente `VQC-7.3.4-MULTICLIP-INTAKE-LEDGER-01` encadeia eventos de registro.
Ele não é o ledger SEALED, não concede acesso selado e seu SHA-256 não é assinatura digital.
As verificações reduzem aliasing e substituições detectáveis, mas não protegem contra um
operador privilegiado ou comprometimento do sistema operacional.

Fluxo obrigatório, sem promoção automática:

~~~text
INTAKE -> INSPEÇÃO AUTORIZADA -> REGISTRO TÉCNICO COMPLETO -> VALIDAÇÃO CANÔNICA
~~~

Registro e validação local:

~~~powershell
python scripts/validate-multiclip-tracking-dataset-offline.py register-intake `
  --source-root C:\midia-autorizada --relative-path clip.mp4 `
  --intake C:\relatorios\intake.json --ledger C:\relatorios\intake-ledger.json `
  --intake-id intake-d01 --video-id video-d01 --clip-id clip-d01 `
  --correlation-group-id grupo-confirmado --actor operador-local `
  --confirmation-reference autorizacao-explicita `
  --origin-statement "Origem confirmada pelo operador." `
  --authorization-id autorizacao-d01 --related-media piloto-historico.mp4

python scripts/validate-multiclip-tracking-dataset-offline.py validate-intake `
  --intake C:\relatorios\intake.json --ledger C:\relatorios\intake-ledger.json `
  --verify-source
~~~

O hashing usa leitura binária por streaming em descritor verificado, sem decodificação.
Symlinks, junctions/reparse points, hardlinks, traversal, troca detectável de identidade e
sobrescrita dos artefatos de saída são rejeitados. `--verify-source` relê somente o arquivo
explicitamente registrado e compara hash, tamanho, identidade e metadados físicos.

## F2 — procedimento bloqueado para um candidato DEVELOPMENT

`development-candidate-01.mp4` é um nome sintético e permanece
`PROVISIONAL_CANDIDATE`; nenhum passo abaixo autoriza a leitura de uma mídia
real. A incorporação deve ocorrer nesta ordem, interrompendo ao primeiro gate
que não esteja comprovado:

1. obter confirmação humana escrita da origem, responsável, permissão de uso, restrições,
   jogo/sessão e eventual uso anterior no VQC;
2. confirmar a relação com todos os candidatos declarados da mesma gravação,
   congelando um único `correlationGroupId` e impedindo que o grupo atravesse splits;
3. obter autorização separada e explícita para ler os bytes de D01; sem ela, não executar
   hash, ffprobe, FFmpeg, OpenCV ou reprodução;
4. calcular SHA-256 por descritor local verificado, comparar tamanho e identidade antes/depois
   da leitura e registrar o valor somente no registry privado revisado;
5. congelar D01 como `POLICY_DEVELOPMENT`; nunca usar D01 como avaliação selada independente
   se ele ou seu grupo participaram de desenvolvimento;
6. com autorização de conteúdo ainda válida, verificar visualmente se uma janela contém 22
   atletas observáveis, câmera adequada e pré-snap útil; falha torna o clipe inelegível sem
   executar tracker;
7. confirmar T=0 humano e extrair dez frames em diretório novo fora do Git, sem sobrescrever
   artefatos; validar hashes, cronologia e `FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS`;
8. atualizar e congelar hashes do manifesto/frame set no registry, validar assignment e
   iniciar ledger novo ou corretamente vinculado;
9. produzir a âncora humana de 22 caixas + 22 `TORSO_CENTER` na interface cega, salvando
   rascunho e exigindo confirmação individual;
10. produzir trajetórias humanas posteriores separadamente; o runner recebe somente registry,
    manifesto/pixels e inicialização do frame 0;
11. executar trackers e avaliador somente depois de todos os gates, gerando saídas novas fora
    do Git e sem promoção para agentes táticos.

Inventários administrativos não autorizam hashing, abertura ou decodificação;
esses passos exigem gates separados e artefatos privados fora do Git.
