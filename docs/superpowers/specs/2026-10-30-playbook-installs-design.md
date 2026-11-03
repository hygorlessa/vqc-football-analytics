# VQC — Playbook e Installs

Status: aprovada para implementação pelo usuário em 30/10/2026.

Revisão independente de prontidão para planejamento concluída em 30/10/2026: nenhuma pergunta importante pendente. Não equivale à validação de implementação.

Adendo solicitado pelo usuário após a revisão: formação adversária desenhada no mesmo campo, exatamente 11 jogadores por lado nas jogadas prontas e seletores de formações predefinidas com posições nomeadas. Os três screenshots fornecidos pelo usuário são referências funcionais deste adendo. O usuário concordou em seguir após esclarecer a diferença entre classificação de vídeo e modelos editáveis.

Prévia descartável: `.superpowers/brainstorm/hudl-playbook-20261030/content/playbook-preview-v1.html`. Conferida no Edge: biblioteca, navegação ao editor e installs; botão de mover trocou a ordem A/B para B/A. Imagens locais `library-preview.jpg` e `install-preview.jpg` no diretório da sessão. A prévia não salva dados, não implementa o editor completo e não substitui os testes futuros do produto.

## Objetivo e decisões do usuário

Trazer ao VQC a criação de jogadas de ataque, defesa e special teams e a montagem de installs com essas jogadas, usando a estética atual do VQC. Melhorar os problemas de usabilidade encontrados na comunidade. O usuário autorizou pesquisa na sessão Hudl e uma prévia visual, e aprovou seguir para implementação após revisar as questões de alinhamento e o papel da classificação tática do VQC.

Pesquisa e limites: [registro de evidências](../../research/2026-10-30-hudl-playbook.md). A implementação será própria, sem copiar código ou conteúdo tático do Hudl.

## Experiência proposta

Uma entrada **Playbook** na navegação reúne **Jogadas** e **Installs**, com seletor de equipe e abas **Ataque / Defesa / Special teams**. A equipe selecionada fica visível; o servidor verifica acesso. A interface não apresenta uma equipe fictícia quando a consulta falha.

### Biblioteca de jogadas

- Busca por nome, formação, tags e notas; filtros e agrupamentos pertinentes à unidade.
- Cartões com miniatura do desenho, nome, unidade, formação/tipo e atualização. Alternância para lista compacta.
- Criar, editar, duplicar, espelhar, arquivar e restaurar. Arquivar oculta da biblioteca ativa, sem apagar installs ou evidências.
- Seleção múltipla permite montar um install sem arrastar cada card.
- Jogada nova oferece escolha explícita de modelo estruturado para cada lado ou um rascunho vazio. Antes da escolha, dados sem evidência ficam `null`/`UNKNOWN`; não presumir formação, cobertura, front, rota ou responsabilidade.
- Reutilizar a taxonomia analítica já implementada para verificar compatibilidade entre nomenclatura ofensiva escolhida e distribuição que o desenho realmente representa. `2x2` é classificado como doubles/2x2; nomes incompatíveis geram aviso e revisão, nunca coordenadas automáticas. O verificador de snap é de geometria de recebedores/backfield e não gera uma escalação completa, coordenadas individuais, frente defensiva ou modelo de special teams.
- Disponibilizar estruturas de referência selecionáveis: 2 Spread/Doubles 2×2, Trips, Bunch, Stack, Empty 3×2, I-Formation Pro, 4–3 Base, 4–2–5 Nickel, 3–4 Odd e 4–4. Os alinhamentos aproveitados de `TacticalField2D`/taxonomia do VQC preenchem onze posições nomeadas e coordenadas para edição. Entram com origem `VQC_REFERENCE` e `REVIEW_REQUIRED`; não são modelos prontos nem resultado de analytics. O 4–4 veio do rótulo observado no screenshot do Hudl enviado pelo usuário e exige revisão humana. Usuários podem mover jogadores, corrigir rótulos e salvar uma cópia revisada pela comissão.
- As bibliotecas analíticas de snaps e referências de treinador podem sugerir nomenclatura ou evidência e ajudar a verificar compatibilidade, mas não se convertem silenciosamente em modelo de prancheta. A IA não completa as posições ausentes. Quando não existir modelo estrutural conferido, a equipe cria o próprio ou mantém o lado como rascunho incompleto. Aplicar um modelo cria cópia editável; renomear/salvar variante não altera a origem.

### Editor

Campo 2D vetorial, compatível com mouse e toque; controles visíveis para adicionar/remover e posicionar jogadores dos dois lados, rotular posições e escrever responsabilidades. Desenhar rotas, movimentos e bloqueios a partir de um jogador selecionado, marcando pontos no campo e movendo os pontos depois; o início permanece ligado ao jogador. O campo exibe linhas de cinco jardas, marcações hash, laterais e linha de scrimmage, em vez de uma grade de colunas. Desfazer/refazer, espelhar e duplicar permanecem. Nenhuma animação ou simulação 3D nesta entrega.

### Confronto e garantia de 11 contra 11

Dois seletores independentes e pesquisáveis: **Nossa formação** e **Formação adversária**, separados por **vs.**. Ambos carregam jogadores no mesmo campo, com lado próprio, identificador estável, posição/nome editável e cores/símbolos distinguíveis. O lado da equipe é independente de estar atacando ou defendendo: permitir ataque vs. defesa, defesa vs. ataque e confrontos de special teams, como punt vs. punt return. Nome do adversário, front e tipo não substituem o desenho do alinhamento adversário.

Os jogadores dos dois lados podem receber rotas, bloqueios, movimentos e responsabilidades independentes. Ao trocar o modelo adversário, preservar o lado da equipe. Antes de substituir um lado que já tenha edições, explicar que alinhamento e instruções daquele lado serão substituídos e oferecer cancelamento; não transferir rotas para jogadores diferentes por coincidência de rótulos. Desfazer recupera o estado anterior completo.

Cada lado tem 11 vagas de jogador, com contador visível **Nossa equipe: n/11 · Adversário: n/11**. IDs são únicos; rótulos como CB podem se repetir. Não permitir um 12º jogador. Um rascunho pode ter vagas incompletas e ser salvo para recuperação; ele fica marcado como **Incompleto** e não pode ser incluído num install nem exportado/apresentado como jogada pronta. Para marcar **Pronta**, os dois lados devem conter exatamente 11 jogadores, cada um com posição/nome preenchido e coordenadas válidas. A validação ocorre na interface e no servidor, inclusive ao adicionar/atualizar a revisão de um item de install. A garantia é de composição 11 contra 11, não uma certificação automática de legalidade da formação. Nenhum contador 11/11 atesta sozinho que os locais estejam taticamente corretos.

Excluir um jogador de uma jogada em edição torna a revisão um rascunho incompleto; não elimina a revisão pronta já preservada em um install. Nenhuma rotina completa vagas ausentes com jogadores ou posições inventados. Catálogo, duplicação, espelhamento, importação e recuperação de rascunho obedecem à mesma contagem e identidade por lado.

Referências enviadas: o primeiro anexo mostra o confronto de special teams com instruções de ambos os lados; o segundo mostra busca de formações; o terceiro mostra um alinhamento ofensivo nomeado como 2 SPREAD e o outro lado rotulado. Os rótulos e a geometria daquele screenshot podem servir de ponto inicial de revisão, mas coordenadas estimadas no protótipo não são certificação tática. O texto digitado no filtro defensivo não comprova qual modelo está aplicado no campo. Não cadastrar aquele desenho como 4-4 nem outra formação como validada só por esse texto ou pela posição aproximada em screenshot. Antes de publicar modelo pronto, conferir nome, jogadores e alinhamento na fonte autorizada ou com treinador.

Nome obrigatório e campos opcionais: formação e conceito no ataque; front, pressão e cobertura na defesa; tipo de jogada e tipo adversário em special teams. Notas, tags e contexto adversário opcionais em todas. Campos livres não equivalem a classificações produzidas por análise.

Salvar confirma gravação remota somente após resposta do servidor. Rascunho local é recuperável, identificado como tal e isolado por usuário/equipe/jogada. Falha de armazenamento local ou remoto é mostrada sem mensagem falsa de sucesso. Rotação e redimensionamento não reiniciam o desenho. Ao sair com alterações, oferecer salvar, manter rascunho ou descartar.

Anexar referências de snaps/clipes já autorizados do VQC, com origem e acesso ao vídeo; sem upload/importação do Hudl. Ausência de vídeo é válida para uma jogada criada pelo coach. O backend valida a propriedade/acesso de cada referência; jamais aceita o ID como prova de autorização.

### Installs

- Nome obrigatório, descrição, unidade e data opcional. Cada install pertence a uma equipe e a uma unidade; não mistura ataque/defesa/ST nesta entrega.
- Adicionar várias jogadas da biblioteca, buscar e filtrar, organizar em seções nomeadas, mover entre seções, ordenar por arraste ou botões/teclado e remover do install sem remover da biblioteca.
- Duplicar um install inteiro com novo identificador. Sem duplicação acidental do mesmo cartão na mesma seção; uma jogada pode reaparecer em seções diferentes.
- Cada item guarda uma cópia da revisão selecionada da jogada. Editar a biblioteca não muda silenciosamente um install preparado. Mostrar atualização disponível e permitir substituição explícita pela revisão atual; arquivamento da origem não quebra o material.
- Modo apresentação/leitura com navegação anterior/próxima e lista, utilizável no celular, preservando posição durante rotação.
- Impressão dedicada em retrato/paisagem com um ou dois cartões por página, notas e responsabilidades em páginas adicionais quando necessário; salvar como PDF pela impressão do navegador. Exportar o desenho individual em SVG e PNG. Textos longos não são truncados no PDF.

### Acesso e integração

Usar autenticação e membros de equipe existentes. Acesso interno da comissão: HEAD_COACH e COORDINATOR editam; POSITION_COACH e SCOUT leem. Não ampliar permissões existentes implicitamente. Esta entrega não cria portal de atletas, mensagens, compartilhamento público nem métricas de estudo; esses recursos exigem um escopo próprio de destinatários e registros reais de leitura.

Game Plan recebe ligação para a biblioteca/installs. Os desenhos locais existentes podem ser importados por escolha do usuário para uma equipe autorizada, com prévia e identificação da origem. A importação é idempotente e não apaga o armazenamento antigo. Como os desenhos antigos podem conter apenas deslocamentos sobre presets, não reconstruir posições ou rotas ausentes por adivinhação: marcar conteúdo incompleto e solicitar revisão antes de salvar uma versão completa.

As chamadas e regras existentes da matriz de contragolpe continuam funcionando. Desenhos do coach são planejamento, não fatos observados. Referências a snaps não promovem automaticamente os campos autorais a evidência analítica. Não alterar SnapMaster, índices de vulnerabilidade, exportações Excel ou contratos de implantação.

## Aparência

Preservar o shell navy/slate, tipografia e ícones do VQC; cyan para ação/seleção, indigo para organização e emerald para confirmação real de gravação. Campo escuro com marcações discretas e símbolos legíveis. Biblioteca à esquerda, área principal e painel de propriedades quando houver espaço; no celular, áreas empilhadas e propriedades em painel acessível. Sem rolagem horizontal da página inteira para alcançar ações primárias.

Prévia autorizada é descartável e claramente identificada. Desenhos e nomes ilustrativos da prévia não são sugestões táticas nem dados de equipes reais; não serão carregados no produto.

## Decisões técnicas propostas pelo assistente

- Reutilizar React, TypeScript, Tailwind, Express, Zod e Firestore existentes; não instalar biblioteca de desenho por padrão.
- Separar o modelo de desenho (`PlayDiagram`) do modelo atual `PlaybookCall`, que exige propriedades defensivas e alimenta a matriz. Agrupar desenhos em uma biblioteca por equipe/unidade, com ligação opcional a um `TeamPlaybook` compatível. Isso evita forçar special teams num contrato defensivo ou reescrever dados existentes.
- Definir `FormationTemplate` como formação autoral explicitamente estruturada, com lado/unidade, 11 identidades estáveis e rótulos, coordenadas normalizadas, orientação, fonte e status `DRAFT`/`COACH_REVIEWED`. `COACH_REVIEWED` identifica revisão humana para reuso, não prova universal de legalidade; arquétipos analíticos não aceitam coordenadas ausentes. Sugestões analíticas conservam sua própria proveniência e status, sem preencher um template.
- Persistir documentos novos sob `teams/{teamId}/playDiagrams` e `teams/{teamId}/playInstalls`, com IDs gerados no servidor, timestamps, autor, revisão e estado de arquivamento. Seções/itens do install usam subcoleções ou outro formato limitado que evite ultrapassar o limite de um documento Firestore; a escolha final cabe ao implementador.
- Cada mutação exige revisão esperada e comparação atômica. Conflito retorna 409 e conserva o rascunho, oferecendo recarregar ou salvar cópia; não sobrescrever silenciosamente. Operações de reordenação preservam todos os itens ou falham integralmente.
- Persistência deve impor limites documentados para texto, pontos, jogadores e tamanho do payload. Validação rejeita valores não finitos, referências fora da equipe e propriedade indevida. Desenho usa coordenadas normalizadas para independência da tela.
- A equipe inicial vem de contexto autorizado do servidor, sem reutilizar o fallback hardcoded de `TeamSettings`. Se faltar contexto, pedir escolha/ID e validar; nunca fabricar associação. A escolha de equipe só carrega dados após autorização.
- Servidor é fonte da biblioteca; armazenamento local serve rascunhos e importação legada. Não prometer sincronização offline completa ou colaboração em tempo real.
- Não usar geração de IA ou serviços pagos para desenhar, revisar ou completar jogadas nesta entrega.
- Trabalhar na raiz ativa `C:/Users/hygor/Downloads/vqc`, atualmente sem Git; não mover alterações a repositórios aninhados, inicializar Git, publicar ou implantar como parte deste escopo.

Cabe ao implementador definir nomes finais de módulos/endpoints, divisão dos componentes, limites conservadores de payload e detalhes de interação, mantendo estas condições. Reutilizar geometria e apresentação existentes apenas quando não carregar defaults táticos ou dependências analíticas indevidas.

## Critérios de aceitação

1. Criar, salvar, reabrir e editar uma jogada em cada unidade, preservando desenho dos dois lados, campos, notas e responsabilidades; rascunho vazio permanece vazio sem inferências. Uma revisão pronta exige exatamente 11 jogadores nomeados e posicionados por lado; completude é separada da conferência tática.
2. Duplicação e espelhamento geram versões independentes; desfazer/refazer restaura posição e linhas; mudanças de tamanho de tela não alteram coordenadas.
3. Falha de rede, falha de armazenamento local, navegação e conflito de revisão são visíveis e não perdem silenciosamente trabalho nem exibem sucesso falso.
4. Montar install com várias jogadas, seções e ordem; salvar/reabrir, duplicar, remover item e atualizar revisão explicitamente, preservando a biblioteca original.
5. Arquivamento/restauração preserva installs e impede referências quebradas; consultas de outra equipe e mutações por perfis somente leitura são negadas.
6. Referências de vídeo só abrem conteúdo autorizado; nenhum campo autoral é publicado como observação analítica.
7. Importar um desenho legado uma vez, preservando o original e sinalizando campos ausentes; repetir não cria duplicata.
8. Navegação móvel e apresentação funcionam; impressão retrato/paisagem preserva ordem e texto longo; PNG/SVG do desenho mantêm geometria e rótulos.
9. Executar `npm test`, `npm run lint` e `npm run build`; registrar falhas preexistentes separadamente e verificar os novos fluxos no navegador. Nenhuma alegação de validação em produção sem executá-la.
10. Buscar e aplicar modelos estruturados independentes para nossa equipe e adversário, carregando 11 posições nomeadas e coordenadas explícitas por lado. Trocar um lado não altera o outro; editar ou renomear a cópia não modifica o modelo de origem.
11. Validar casos 10/11, 11/10, 11/11, 12/11, IDs duplicados, nomes vazios e coordenadas inválidas: somente o caso completo e válido pode virar revisão pronta ou entrar num install. Rascunhos incompletos continuam recuperáveis. Desfazer, espelhar e reabrir preservam IDs, nomes, lados e contagem.
12. Compatibilidade analítica: modelo ofensivo com distribuição 2x2 pode exibir doubles/2x2 conforme a regra canônica; modelo com distribuição 3x1 não pode ser confirmado como doubles/spread genérico só pelo nome. Classificador inexistente/ambíguo, defesa e special teams não recebem coordenadas por inferência. Conflito indica revisão pendente sem apagar o nome autoral.
13. Desenho manual: cada linha começa num jogador posicionado; clique acrescenta pontos, concluir exige pelo menos um ponto diferente da origem, cancelar descarta a prévia, mover o atleta desloca também a origem da linha, e pontos intermediários/finais podem ser editados ou removidos.
14. Campo: laterais, linhas de cinco jardas, hashes alinhados ao modelo NCAA de referência e linha de scrimmage são visíveis; redimensionar conserva a proporção e as coordenadas dos jogadores.
15. Modelos VQC de referência criam 11 atletas nomeados e posicionados por lado, preservam classificação `VQC_REFERENCE / REVIEW_REQUIRED` e nunca são apresentados como revisados automaticamente.

## Ordem de entrega

Domínio/persistência/autorização → editor e biblioteca → installs/apresentação/exportação → importação legada e integração → validação. São partes de uma entrega coerente, não motivo para encerrar após uma demonstração local sem persistência.
