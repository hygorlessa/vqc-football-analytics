# Hudl Playbook: pesquisa para o VQC

Data: 30/10/2026. Objetivo: compreender fluxos para uma implementação própria no VQC, preservando seu visual e contratos. Nenhum código, ativo visual ou conteúdo tático privado do Hudl foi incorporado.

## Evidência e limites

A sessão autenticada foi acessada pela extensão oficial do Edge após o usuário compartilhar a aba. A inspeção navegou por bibliotecas, formulários de criação, um install existente e um cartão existente. Não salvou, adicionou, removeu, compartilhou nem reordenou conteúdo. Nenhum teste de gravação, recuperação, concorrência ou exportação concluída foi executado no Hudl.

O plugin REA foi solicitado e seu roteiro foi consultado. Seus instrumentos MCP não estavam disponíveis na sessão; a inspeção ao vivo usou Computer Use. Não há Evidence IDs, captura de rede, código descompilado nem pacote AgentEnv. Não descrever esta pesquisa como uma captura REA.

## Confirmado pela interface autenticada

Entrada: [Playbook](https://www.hudl.com/playtools/playbook/manage/264646). Identificadores de cartões, installs, nomes de jogadas e responsabilidades privadas foram omitidos deste registro.

| Fluxo | Observação direta |
|---|---|
| Unidades | Offensive, Defensive e Special Teams; bibliotecas e installs por unidade. |
| Ataque | Criação com Formation, Play e Def. Front. Agrupamento por Play Name, Formation ou Def Front. |
| Defesa | Criação com Front, Stunt/Blitz, Coverage e formação adversária. Agrupamento correspondente. |
| Special teams | Criação com tipo da jogada, nome e tipo adversário. Agrupamento por Play Type, Play Name ou VS. |
| Desenho | Campo com jogadores e zoom; cartão existente com rótulos de posições e tabela de responsabilidades. |
| Clipes | O editor informa limite de até três clipes da biblioteca. |
| Biblioteca | Alternância lista/grade; controles de impressão e compartilhamento. |
| Installs | Criação com nome e descrição; lista ordenável alfabeticamente, por criação ou atualização; botão Import presente, sem fluxo de importação inspecionado. |
| Montagem | Add plays abre busca e seleção por caixas; uma jogada já incluída aparece desabilitada. Há criação de nova jogada pelo seletor. |
| Organização | Instrução explícita de arrastar para reordenar ou agrupar jogadas; gesto não executado. |
| Uso do install | Present, Preview, Print, Edit; lista de destinatários e aba Activity. Não verificadas métricas nem alteração de permissões. |
| Impressão | Seletor de orientação retrato/paisagem antes da geração. Geração não executada. |
| Leitura | Cartão com retorno ao install e seletor para pular entre jogadas. |

Limites: nem todos os controles de desenho ficaram expostos na sessão; curvas, atalhos, desfazer/refazer, espelhamento e animação não foram verificados. Não inferir ausência dessas funções. O campo ultrapassou a largura visível em algumas observações, mas isso não estabelece um defeito geral ou recorrente do produto.

## Documentação pública

- [Play Tools](https://www.hudl.com/products/playtools): desenho, templates reutilizáveis, distribuição de installs e estudo. Practice Scripts é um produto/fluxo distinto; não atribuir sua disponibilidade offline a todo Playbook.
- [Adicionar jogadas — Hudl Classic](https://support.hudl.com/s/article/add-plays-playbook-hudl-classic?language=en_US&topic=Playbook), [visualizar](https://support.hudl.com/s/article/view-playbook-hudl-classic?language=en_US), [criar installs](https://support.hudl.com/s/article/create-installs-hudl-classic?language=en_US), [imprimir](https://hudl.my.site.com/support/s/article/print-playbook-hudl-classic?language=en_US): conteúdo indexado oficial, mas abertura integral encontrou erro de CSS. Usado como suporte secundário; a observação autenticada prevalece para os itens acima.
- [Artigo oficial de 2017](https://www.hudl.com/blog/dont-overlook-your-playbook-when-gearing-up-for-the-season) e [reutilização de formações em 2017](https://www.hudl.com/blog/learn-from-the-pros-playbook): evidência histórica, não prova das funções atuais.

## Comunidade: problemas encontrados, sem ranking estatístico

A pesquisa reuniu relatos de seis autores em três discussões, além de um comentário em discussão de descoberta de produto. É uma amostra pequena e espontânea; não permite afirmar quais são as reclamações mais frequentes de todos os clientes.

| Relato | Fonte primária | Oportunidade para o VQC |
|---|---|---|
| Estado de script muda ao girar o dispositivo; pedido de exportação de imagem; outros comentários sobre bugs | [Discussão de setembro/2025](https://www.reddit.com/r/footballstrategy/comments/1nt9fqi/will_hudl_ever_be_fixed/) | Preservar seleção, posição e rascunho durante redimensionamento; exportação explícita. |
| Organização e montagem de cards em scripts consideradas difíceis | [Comentário de junho/2026](https://www.reddit.com/r/footballstrategy/comments/1tvathf/comment/opgbymn/) | Busca, filtros, seleção múltipla e reordenação também por botões/teclado. |
| Dificuldades com PDF e formatação | [Comentário de setembro/2026](https://www.reddit.com/r/footballstrategy/comments/1wqcxb5/comment/pc3c3xd/) | Layout próprio de impressão, ordem previsível, responsabilidades sem corte. |
| Excesso de material pode poluir a organização | [Discussão Building a playbook](https://www.reddit.com/r/footballstrategy/comments/1wqcxb5/building_a_playbook/) | Separar biblioteca de conteúdo selecionado para cada install. |
| Tempo gasto criando jogadas | [Comentário em descoberta de produto](https://www.reddit.com/r/footballstrategy/comments/1ooxo04/comment/nn97406/) | Duplicação independente, espelhamento e reutilização de formações autorais. Evidência de menor peso pelo contexto da discussão. |

Há elogios à reutilização e impressão em [Play cards](https://www.reddit.com/r/footballstrategy/comments/1tvathf/play_cards/) e aos installs na discussão Building a playbook. Não há base suficiente para afirmar corrupção recorrente de installs, ausência de quizzes ou perda generalizada de playbooks.

Prioridade proposta por impacto e concretude: preservação do trabalho → organização/montagem → impressão. Essas são decisões para o VQC, não alegações de que o Hudl não oferece soluções.

## Base do VQC verificada

- Workspace ativo: `C:/Users/hygor/Downloads/vqc`; não é a cópia arquivada em `_centralizado` e não é um repositório Git na raiz.
- `src/components/field/TacticalField2D.tsx`: desenhos locais em `vqc_custom_play_designs`, posições/rotas personalizadas e evento `vqc:play-design-saved`.
- `src/pages/GamePlanBoard.tsx`: consome desenhos locais e matriz de contragolpe.
- `server/types/football.ts`: `TeamPlaybook` e `PlaybookCall` têm escopo de chamadas táticas OFFENSE/DEFENSE, sem desenho e installs.
- `src/pages/TeamSettings.tsx`, `src/api/client.ts`, `server/routes/api.ts`, `server/db/firestoreRepository.ts`: playbooks por equipe existentes.
- `src/App.tsx`, `src/components/Navigation.tsx`, `docs/design.md`: shell escuro, slate/navy, cyan/indigo e emerald para estados.

Continuidade: proposta aprovada em `docs/superpowers/specs/2026-10-30-playbook-installs-design.md`. O estúdio Playbook foi implementado no VQC. Consulte a seção abaixo para a revisão seguinte do editor de desenho.

## Follow-up: desenho de jogadas e modelos de referência

Data: 30/10/2026. A revisão do editor encontrou que o botão “Adicionar rota” criava sempre um segmento reto e a área desenhada mostrava divisões verticais, sem a estrutura visual de um campo de futebol.

- Hudl divulga desenho de jogadas com templates reutilizáveis e instalações compartilháveis em [Play Tools](https://www.hudl.com/products/playtools). A sessão autenticada previamente compartilhada confirmou bibliotecas por unidade, cartões com diagrama e instalações. Detalhes do gesto de desenho não foram capturados, então a ferramenta VQC implementa um fluxo próprio de pontos clicáveis.
- A amostra comunitária continua qualitativa: há relatos sobre bugs e limitações ao reconhecer formações — [discussão no r/footballstrategy](https://www.reddit.com/r/footballstrategy/comments/1nt9fqi/will_hudl_ever_be_fixed/). Não é uma estimativa representativa de todos os treinadores.
- O editor agora permite desenhar Rota, Movimento e Bloqueio começando num atleta posicionado, definir pontos no campo, concluir/cancelar e ajustar pontos. O arrasto do jogador atualiza a origem da linha.
- O gramado mostra laterais, linhas a cada cinco jardas, hashes com separação de referência universitária e linha de scrimmage. O [NFL rulebook](https://operations.nfl.com/the-rules/nfl-rulebook/) distingue hash marks universitárias a 60 pés da lateral das profissionais a 70 pés e 9 polegadas. As marcações são de campo tático; não representam uma posição real da bola ou número de jardas do jogo.
- Modelos editáveis preenchidos: Doubles 2×2, Trips Right/Left, Bunch Right, Stack Right, Empty 3×2, I-Formation Pro, 4–3 Base, 4–2–5 Nickel, 3–4 Odd e 4–4. As posições e coordenadas vêm das referências visuais/taxonômicas do VQC; o 4–4 é incluído por aparecer no material Hudl fornecido pelo usuário. Todos os modelos entram com `VQC_REFERENCE / REVIEW_REQUIRED`, podem ser movidos/renomeados e não recebem certificação tática automática.
- Arquivos centrais: `src/components/playbook/formationReferenceTemplates.ts`, `src/components/playbook/playDiagramTools.ts`, `src/components/playbook/TacticalFieldSvg.tsx`, `src/components/playbook/PlayDiagramEditor.tsx`.
