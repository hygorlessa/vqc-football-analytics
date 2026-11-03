# VQC P8.5 — Film Room: rolagem unificada e reprodução próxima do vídeo

**Escopo:** apresentação React no Film Room, desenvolvimento isolado. Nenhuma alteração nos serviços, permissões, dados táticos, GOLD, HOLDOUT ou deploy.

## Problema observado

A versão P8.3 mostrava no desktop, em **Normal**, duas colunas 52%/48% com duas barras de rolagem internas. Isso separava visualmente filme e relatórios, tornava incerto onde rolar e colocava os controles de reprodução depois de ações de coach (T=0, marcação de snap) e metadados, distantes do vídeo.

## Decisão de interface

- **Normal:** um único fluxo vertical na área Film Room; mídia centralizada com largura máxima de **860 px** em desktop, mantendo proporção 16:9. Relatórios/tabs imediatamente *abaixo*, usando a largura disponível.
- **Teatro:** o mesmo fluxo e a mesma barra de rolagem, mas **sem o limite de 860 px**, ampliando a mídia para a largura disponível. Não há desmontagem ou troca de fonte de vídeo.
- **Foco:** overlay com sua própria rolagem, alternativa de tela cheia do P8.3; sai pelo botão ou Escape.
- **Celular:** a área de conteúdo permanece sem barra de rolagem vertical própria, deixando o scroll com o `main` do aplicativo P8.1/P8.2. Apenas trilhas de snap/frames e tabs usam rolagem **horizontal** própria.
- **Player:** abaixo do quadro do vídeo, na ordem: régua clicável de tempo, barra compacta **Play/Pause, passo de frame, ±5 s, Snap T=0, velocidades e timestamp**, e zoom/reset. Só depois ficam confirmação/correção T=0, novas marcações e faixa de frames. O scroll de zoom continua restrito ao viewport da mídia.

A barra de reprodução ganha `data-testid="vqc-playback-dock"` para testes de proximidade. Preservar UI dedicada a T=0 é intencional: **nenhum comando de coach deve ser executado automaticamente pela reprodução**.

## Contratos e verificação

- Não altera `SnapMaster`, evidência, controle de IA, `playbackSrc`, `currentTime` nem as APIs. `FilmPlayer` continua único no DOM.
- Atualiza os testes estruturais antigos, que exigiam o split 52/48 e duas rolagens.
- Acrescenta `tests/vqc-p85-filmroom-unified-layout.test.ts` com ordem dos controles, presença dos handlers, ausência do split e invariantes Normal/Teatro/Foco.
- O browser test P8.4 é uma camada separada. Ainda é necessário validar o resultado do novo SHA no GitHub Actions; **não considerar o CI antigo como evidência de aprovação deste patch**.
- Android físico segue pendente conforme decisão do usuário.

Sem custo em Vertex e sem mídia privada.
