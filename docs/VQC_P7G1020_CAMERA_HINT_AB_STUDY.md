# VQC P7-G10.20 — A/B da câmera (DEVELOPMENT, offline)

## Objetivo

Medir — sem pressupor o resultado — se informar ao Vertex a perspectiva real
da filmagem melhora a **classificação estrutural pré-snap**. A PR #19 tornou
a escolha da câmera opcional e criou orientações para All-22, Endzone,
Drone, Broadcast, Wide/Sideline e móveis; esta etapa define como testar
essas orientações sem misturar clipes diferentes, alterar rótulos humanos
ou excluir abstenções desfavoráveis.

**Nenhum vídeo foi lido e nenhum `generateContent` foi executado nesta PR.**
O contrato TypeScript em
`server/football/cameraHintPairedDevelopmentP7G1020.ts` apenas aceita
**duas previsões originais já existentes** por amostra e calcula métricas
de comparação. Os testes usam exclusivamente dados sintéticos.

## Pareamento obrigatório

Amostra = **um snap canônico, um frame com hash SHA-256** e uma referência
independente de coach vinculada ao mesmo frame.

Duas execuções separadas e identificadas:
- **A / sem hint:** mesmo frame/modelo/configuração, nenhuma indicação de câmera.
- **B / com hint:** mesmo frame/modelo/configuração, texto contextual obtido de uma
  câmera declarada pelo coach, mas cujo ângulo deve ser visualmente conferido.

Validações offline rejeitam: HOLDOUT; repetição do mesmo snap mesmo em runs
diferentes; reutilização de ID de execução; modelos, configurações ou
**templates de prompt diferentes**; hash de frame ou referência incompatível;
labels de braço trocados; JSON fora do contrato; campos inesperados; alegação
de referência independente com `reviewerId` igual ao dono; e thresholds
inválidos. A checagem dos hashes e campos **não prova criptograficamente**
a identidade da imagem, revisão humana, prompt efetivo ou origem da
inferência. Esses controles dependem de uma **cadeia de custódia externa,
assinada e verificada** antes da análise de mídia real.

Para um estudo verdadeiro, registrar e auditar o prompt efetivo e a
composição das duas requisições, garantindo que **somente** o trecho de
câmera difere. Intercalar ou randomizar ordem dos braços, para reduzir
efeitos de versão, ordem e variabilidade de geração. Repetir múltiplas
vezes com seeds (se suportadas); auditar efeitos de pensamento e limites
de saída idênticos. Reservar os custos antes de cada chamada e reconciliar
uso em ledger transacional. Este avaliador não concede permissão para
nenhuma chamada Vertex.

## Saídas interpretáveis

- `total`: todas as amostras admitidas, inclusive rótulo humano UNKNOWN.
- `knownReference`: denominador de acurácia em que o coach foi capaz de
  identificar uma das três categorias existentes.
- `baselineResolved` e `hintedResolved`: respostas não UNKNOWN de cada
  braço. `UNKNOWN` fica explícito, nunca vira acerto.
- `baselineStrictCorrect` e `hintedStrictCorrect`: acertos contando
  abstenção como não-acerto; além disso, matriz pareada **bothCorrect**,
  **baselineOnlyCorrect**, **hintOnlyCorrect**, **bothNotCorrect**.
- `improvementPercentagePoints`: diferença descritiva em pontos percentuais
  sobre o **mesmo denominador humano conhecido**.
- `discordantPairs` e fração de melhorias dentre as discordâncias: mostram
  se o ganho líquido vem de flips relevantes ou poucas mudanças.
- Métricas por câmera **e por jogo**, evitando que um lote fácil de sideline
  oculte piora em Endzone/Drone.

Parâmetros preliminares para **piloto**: pelo menos 50 snaps distintos em
5 jogos, 80% de referência humana scoreable, 80% das respostas com hint
resolvidas, 20 pares discordantes e ganho estritamente positivo em acurácia
estrita. Câmera `UNKNOWN` ou `OTHER` torna o piloto insuficiente para
demonstrar o efeito de uma câmera conhecida. **São parâmetros provisórios
de desenho de estudo**, não metas clínicas/científicas de qualidade.
Mesmo a aprovação retorna
`PROVISIONAL_GAIN_NOT_CAUSAL_OR_CERTIFIED`, nunca certificação.

## Escopo estrito da medida

O `SingleFramePredictionSchema` existente só distingue
`TRIPS LEFT`, `TRIPS RIGHT`, `DOUBLES 2X2` e `UNKNOWN`.
A avaliação A/B **não mensura** detecção dos 22 atletas, continuidade de
identidade, posição nominal, bloqueio, gaps, cobertura, motion ou conceito.
Esses eixos exigem rastreadores e referências humanas específicos; nenhum
aumento no A/B deve ser vendido como melhora geral de leitura de jogadores.

Os snaps de uma mesma partida são correlacionados; métricas agregadas
não produzem, por si, evidência causal ou intervalo de confiança de jogos
independentes. Futuras análises por cluster/jogo e avaliação independente
de holdout poderão ser planejadas somente após autorização própria e
checagem de vazamento. **Nunca usar GOLD/HOLDOUT congelados para escolher
prompts, hiperparâmetros ou thresholds.**

## Material original existente

Registros de procedência e autorização de seis clipes DEVELOPMENT
(D01–D06) foram identificados no histórico do projeto. O registro
`.vqc-remote/STATUS.md` confirma que o runner local **não** é um terminal
PowerShell geral nem dá acesso livre aos vídeos privados. Os MP4/frames
não estavam acessíveis nesta sessão; a detecção de ângulo de câmera
nesses filmes, a classificação humana e a avaliação A/B real ficam
**PENDENTES**, não **PASS**. Nomes como `Wide - Clip 008.mp4` não provam
All-22. Captura de tela não prova filmagem Broadcast.

A autorização anterior D01–D06 permite preparação de avaliação offline,
mas explicitamente não cobre treinamento, deploy, nuvem nem chamadas pagas;
este protocolo não reinterpreta essas restrições. A autorização geral do
usuário para usar créditos promocionais não substitui um teto real e o
ledger de reserva atômica exigidos pela issue #11. Antes de qualquer
experimento real, confirmar escopo, arquivos, hashes, direitos, consentimento
e isolamento de DEVELOPMENT, junto às travas financeiras.

## Próximas etapas

1. Resolver acesso **autorizado e auditado** às mídias DEVELOPMENT e
   demonstrar identidade/hashes de frames sem tocar GOLD/HOLDOUT.
2. Separar amostras por Endzone, Drone, All-22 e Broadcast **após
   validação visual humana**, não por nomes de arquivo.
3. Com limites e cobranças operacionais já validados, gerar os dois
   resultados originais por frame com modelo e configuração fixos.
4. Executar este agregador offline e investigar regressões por partida,
   por câmera e por taxa de abstenção.
5. Validar depois métricas **por jogador e por trajetória** com seus
   contratos próprios; documentar diferenças e revisões humanas.

Não houve merge, deploy, acesso a mídia privada, treinamento ou utilização
de créditos com esta etapa.
