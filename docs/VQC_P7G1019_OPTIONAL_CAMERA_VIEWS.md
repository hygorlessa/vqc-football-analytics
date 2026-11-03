# P7-G10.19 — Tipo de câmera opcional no upload e leitura multimodal condicionada

**Status: DRAFT, sem deploy, merge, gastos Vertex, treinamento ou acesso a HOLDOUT/GOLD.**

## Decisão de produto

Cada arquivo de vídeo recebe, antes do upload, uma escolha **opcional** e independente de outras câmeras ou arquivos:

| Tipo de câmera | Valor salvo | Prioridades de leitura | Limites importantes |
|---|---|---|---|
| All-22 / Coaches film, alto e aberto | `ALL-22` | Estrutura dos 22 atletas **se visíveis**, distribuição, motion, safety depth, rotas | Nome não comprova que todos estão em quadro; números podem ser ilegíveis |
| Endzone axial, de qualquer extremo | `ENDZONE` | Splits OL/DL, gaps, proteção, rush lanes, backfield | Secondary/receivers podem estar fora de quadro; NÃO inferir coverage específica |
| Drone / aéreo | `DRONE` | Geometria, espaçamento, motion, pursuit, landmarks | Perspectiva/paralaxe, imagem pequena, orientação e posse difíceis |
| Transmissão | `TV` | Bola/QB e sequência visível da jogada | Câmera segue a bola; cortes, zoom e replay |
| Wide / lateral aberta | `WIDE` | Alinhamentos e rotas dos atletas visíveis | Não equiparar automaticamente a All-22 |
| Sideline / cabine de imprensa | `SIDELINE` | Rotas e profundidade, alinhamentos visíveis | OL/DL/gaps parcialmente ocultos |
| Móvel / arquibancada | `HANDHELD` | Sequência visível, identificação do snap | Tremor, baixa elevação, oclusão |
| Outro / misto | `OTHER` | Evidência observável caso a caso | Não presumir completude |
| Não sei | `UNKNOWN` | Visão deduzida apenas por frames | Nunca bloquear IA por falta de metadados |

`WIDE`, `ENDZONE`, `ALL-22` e `TV` preservam compatibilidade com uploads legados. Câmeras e cores dos uniformes são agora **campos opcionais independentes**; se nenhum for preenchido, não há objeto `filmIngestContext`. Informar apenas o ângulo grava cores `UNKNOWN`; informar apenas cor grava câmera `UNKNOWN`, sem atribuir à IA certezas inventadas. Campo vazio **não impede** início, retomada nem conclusão do upload e análise.

O ângulo escolhido é `COACH_PREUPLOAD`, um **indício do coach**, não um resultado auditado da visão computacional. A orientação enviada aos quatro agentes film-aware explica capacidades e vieses de cada câmera, exige verificação independente nos frames, orientação esquerda/direita relativa ao ataque, identificação do Center/QB/bola quando visíveis, abstenção `UNKNOWN` em câmera cortada e proíbe confundir cor do uniforme com papel tático. O output `filmAngle` agora aceita `DRONE`; as métricas entre câmeras também o aceitam.

## Uso dos vídeos que já foram disponibilizados

A documentação pré-existente do projeto inclui **seis referências de mídia do bloco DEVELOPMENT** (D01–D06) e uma declaração de operação separada para avaliação offline. Nesta sessão foram recuperados **apenas os registros textuais**, não bytes dos MP4 nem frames; portanto **nenhum dos seis foi assistido, decodificado, rotulado por câmera ou usado para treinar pesos do modelo nesta PR**.

Plano de calibração quando os originais estiverem acessíveis por um caminho expressamente autorizado e com hashes/verificação de split:

- D01, D02 e D06, cujos nomes locais começam com `Wide - Clip`: usar como **candidatos a revisão de ângulo**, não como rótulos positivos automaticamente. O coach deve diferenciar lateral ampla de All-22 e garantir imagem de jogadores dentro do quadro.
- D03–D05, capturas de tela: não atribuir automaticamente `TV`. Confirmar se o conteúdo reproduz transmissão, coaches view ou frames misturados. Em replays/cortes, anotar a descontinuidade e não extrapolar trajetórias.
- Para cada fonte verificada: classificar ângulo por observação humana; medir visibilidade de OL/DL, QB/Center, eligible receivers, profundidade do backfield/safeties, oclusão, frame a frame, troca de câmera, continuidade das identidades e fração de casos `UNKNOWN`.
- Comparação A/B: mesmo clipe e mesma configuração de modelo/prompt/temperatura, com e sem **metadado de câmera fornecido pelo coach**; comparar apenas avaliações independentes de DEVELOPMENT. Priorizar queda de alucinações e cobertura de evidência, não apenas mais tags geradas.
- Gerar relatórios por câmera com as métricas P7-G10.17/18. A imagem/metadata do coach não pode ser transformada em ground truth de formação, motion ou cobertura sem revisão independente.
- Congelar separadamente partições e proveniência para evitar leakage. Não tocar nos arquivos GOLD e HOLDOUT congelados. A declaração operacional anterior D01–D06 **não autoriza treinamento**; uma mudança de escopo e uma pipeline de dados própria são necessárias antes de fine-tuning. Melhorias de prompts e testes sintéticos **não constituem treinamento dos pesos**.

## Testes implementados

`tests/vqc-p7g1019-optional-camera-intelligence.test.ts` verifica:
1. Upload sem ângulo e sem cores não bloqueado.
2. Ângulo isolado e cores isoladas gerando `UNKNOWN` apenas onde faltou evidência.
3. Retrocompatibilidade + `DRONE` no backend e contrato JSON.
4. Falha segura para enum inválido, campos extras/injeção de instruções e cores contraditórias.
5. Orientações por câmera: Endzone não inventa secondary, Drone trata perspectiva e All-22 não prova 22 pessoas visíveis.
6. Seletores de câmera por arquivo, não apenas por jogo.
7. Quatro agentes continuam recebendo `filmIngestHint`.
8. Não inferir câmera do nome do arquivo.
9. Testes E2E Auth/API/Firestore Emulator acionados no workflow por essas alterações, sem acesso real a Cloud Storage nem gasto Vertex.

## Fontes de referência

- NFL Football Operations: All-22 integra imagens de sideline e endzone: https://operations.nfl.com/officiating/the-officials/officiating-development
- NFL Coaches Film: All-22 e High End Zone são ângulos distintos: https://www.nfl.com/_amp/nfl-com-to-offer-fans-coaches-film-with-nfl-game-rewind-09000d5d82ac698a
- Hudl Focus (Sideline e End Zone como câmeras complementares): https://www.hudl.com/sports/football/capture
- Hudl filmagem: privilegiar enquadramento amplo, visibilidade de jogadores, foco e pouca obstrução: https://support.hudl.com/s/article/football-required-recording-workflow-hudl-classic?language=en_US

O próximo marco de calibração visual **não pode ser certificado** até que o acesso aos originais DEVELOPMENT esteja disponível e a inspeção real dos frames seja registrada com procedência. A mudança atual já funciona como preferências de upload e instrução contextual de agentes, e não pressupõe treinamento nem melhora comprovada de acurácia.
