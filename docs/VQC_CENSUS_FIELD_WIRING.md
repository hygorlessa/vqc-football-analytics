# Censo do Film Tagger no campinho

Escritor: Codex. Branch: codex/field-census-wiring, baseada em 3a952ad (PR #155).

Problema: TacticalField2D usa nomes e presets para construir jogadores, com defaults de geometria, backfield e front. Isso não transmite a lista observada pelo Film Tagger.

Implementação: FilmRoom entrega snap.offenseCensus, quantidade de frames e direção declarada do ataque ao CensusFieldBoard. censusFieldModel normaliza o censo e usa a mesma conversão screen-to-offense do servidor. Cada observação gera exatamente um símbolo, preservando função, lado, placement e frameIndex. Não acrescenta jogadores ausentes. O quadro de evidência fica explícito; censos que misturam frames ou orientação incompatível não são desenhados. Observações parciais permanecem parciais.

O template anterior continua acessível em um detalhe chamado Simulação por rótulos. Seus defaults não alimentam o desenho principal do censo. A revisão reconciliada de shell passa ao simulador sem reescrever shellPre.

Limites: o censo não contém coordenadas, largura observada, ordem dos jogadores dentro de cada grupo nem trajetórias. Portanto posições SVG são categorias ilustrativas e não distâncias. Não há inferência de motion, identidade ou projeção de vídeo. A representação do censo é ofensiva; o componente de simulação continua recebendo defensiveAlignment, sem alegação de reconstrução da defesa neste novo quadro. A existência de frameIndex não certifica a observação como verdade humana. Sem censo armazenado não se executa IA automaticamente.

Sem mudança de persistência, Vertex, Cloud Build ou deploy. Validação sintética local; teste visual autenticado e revisão do treinador continuam necessários antes de homologar em vídeo real. Clip 002 e HOLDOUT não foram utilizados.

Verificacao local: npm test: 1631 testes, 1604 aprovados, 27 pulados, zero falhas. npm run lint e git diff --check aprovados. Custos externos: zero.
