# VQC P8.3 — Zoom de vídeo + Teatro + Foco ampliado

**Status: DRAFT / apenas interface; nenhuma alteração em cloud, backend, GOLDs ou HOLDOUT.**

## Inspiração e semântica

O Hudl permite ampliar via scroll/pinça no trackpad, arrastar e dar duplo clique para restaurar o vídeo. VQC implementa esse modelo de interação com controles adicionais para celulares.

**São duas funcionalidades separadas:**
- **Zoom da imagem (1,0× até 5,0×):** transforma apenas os pixels exibidos no elemento `<video>`, preservando `currentTime`, taxa de reprodução, metadados originais, fontes GCS e timestamps T=0. Scroll do mouse/trackpad amplia em torno do cursor; arraste com zoom desloca a imagem dentro de limites; duplo clique e botão 100% restauram. No touch, pinça usa ponteiros múltiplos e os botões ± funcionam como alternativa. Quando está em 100%, o gesto vertical mantém a rolagem da página disponível; quando ampliado, arrastar a imagem não deve movimentar a página.
- **Tamanho da janela:** três modos independentes do zoom. *Normal* mantém o split 52% filme/48% análise no desktop. *Teatro* ocupa toda a largura e coloca a área de observações/análises dos agentes **abaixo** do vídeo. *Foco ampliado* abre o Film Room quase em tela inteira com sobreposição responsiva, topo acessível, rolagem vertical de vídeo/controles/análises e saída por botão ou Escape. O modo Foco é uma alternativa portátil ao Fullscreen API nativo, que pode limitar conteúdos adicionais em navegadores móveis.

A ampliação não altera o arquivo, não melhora a resolução original de origem e não é nova inferência da IA. Dados exibidos por agentes permanecem sujeitos às mesmas verificações de revisão/vínculo de execução já existentes.

## Detalhes de segurança e interação

- Zoom é estado de apresentação local ao FilmPlayer; não chama API, upload, agentes, Firestore ou Vertex.
- Alternar o modo de janela não desmonta o player nem substitui a URL, evitando perder o instante atual.
- Trocar o snap ou trocar de fonte primária para subclipe restaura a imagem em 1×: nenhum outro clip herda pan/zoom.
- `wheel` é um listener explícito não-passivo somente no viewport. Fora da área do vídeo, a rolagem de página segue normalmente.
- Pan limitado a `±(scale - 1) × dimensõesViewport/2`; zoom mínimo 1× e máximo 5×; cálculos não finitos são rejeitados.
- O vídeo é recortado apenas visualmente dentro da sua janela; os overlays de carregamento/erros não são ampliados.
- Área de toque dos controles ±/reset é 44px ou maior. Teclas normais do navegador permanecem disponíveis.

## Testes / aceitação

O teste `tests/vqc-p8-player-zoom-theater.test.ts` cobre funções puras de zoom, limites, posição sob o cursor, reset, não mutação e a integração estrutural dos modos no Film Room. Os testes usuais de TypeScript, Node, build e Chromium são executados pelo CI.

Para homologar em **Android real**:
1. Abrir um vídeo autorizado já existente, sem disparar Full Audit.
2. Em retrato: tocar `+` duas vezes, arrastar e restaurar 100%; abrir Teatro e Foco; rolar até as análises.
3. Em paisagem: pinçar o vídeo, arrastar e restaurar; confirmar que sem zoom a página rola verticalmente sobre o vídeo; em Foco, rolar até T=0 e os relatórios.
4. Em desktop: scroll sobre vídeo deve ampliar, scroll fora deve mover a página, duplo clique deve restaurar; com zoom 3×, testar pan e reprodução. Conferir que alternar Normal/Teatro/Foco não reinicia o clipe.
5. Testar troca de snap e passagem de original para subclipe, confirmando reset do zoom e preservação das evidências.

**Limitação explícita:** o CI atual testa geometria/estrutura e a demonstração móvel separada; não representa E2E autenticado com mídia privada em Android físico. A homologação de gesto pinça ainda depende do teste no dispositivo.

PR empilhada na P8.2. Sem merge, publicação ou custo adicional de Vertex/Firestore.
