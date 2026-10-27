# VQC — localização de interface e exportação (P8)

## Contrato

Idiomas disponíveis: **en-US, pt-BR, es-MX**. Seleção acessível antes e depois do login, no menu móvel e em configurações. Preferência persistida apenas no navegador (`vqc.interface.locale.v1`), com detecção inicial de idioma do browser e fallback para en-US. Não altera contas, Firestore ou preferências de outros treinadores.

## Fronteira entre tradução e taxonomia

- Traduzir navegação, botões, avisos de interface, títulos, descrições e metadados narrativos do Excel V4/V5.
- **Não traduzir**: códigos de cobertura/front, Trips, Bunch, Stack, Nickel, Blitz, Special Teams, Down & Distance, nomes de conceitos e técnicas, valores de enum, chaves JSON/Firestore, IDs, scores, regras numéricas, rótulos de estado de auditoria, nomes de aba, cabeçalhos de coluna e hashes.
- A tradução é somente de apresentação e jamais deve reclassificar ou reprocessar snaps. `UNKNOWN` continua `UNKNOWN`; nenhum dado fica mais confiável com a mudança de idioma.
- Exportação JSON permanece uma representação fiel do banco, *sem transformação*; a UI explica essa distinção.
- As planilhas mantêm o esquema e abas canônicos para não quebrar importações, fórmulas, revisões ou benchmarks. Apenas textos humanos em `README`, `VOCAB`, `DATA_DICTIONARY`, `ENGINE_CONFIG` e métricas do `DASHBOARD` recebem tradução.
- Não traduzir automaticamente livre texto do adversário, comentários humanos ou narrativas da IA usando substituição de tokens. A localização integral dessas narrativas requer um contrato de geração/redação próprio que preserve evidências e referências, e validação específica antes de ser habilitada.

## Garantias

A tradução é determinística, local, sem IA e sem custo de Vertex. Parâmetro opcional `?locale=pt-BR|en-US|es-MX` somente nos endpoints Excel. Ausente ou inválido: inglês legado. As validações devem conferir troca de idioma, persistência no dispositivo, renderização móvel e preservação literal da taxonomia em Excel e JSON.

## Estado / limites

**Implementação inicial** de internacionalização para navegação, autenticação, painel principal, configurações, exportações, Games, Film Room, QC, Advance Scout, tendências, Game Plan, vulnerabilidades, Benchmark, custos, adversários, jogadores e Special Teams. A prévia móvel 100% sintética também permite alternar idiomas localmente, sem conexão de rede. Demais textos históricos não catalogados permanecem em inglês até migração explícita; não se declara a aplicação inteira 100% traduzida sem inventário de cobertura. Relatórios narrativos gerados anteriormente não são traduzidos retroativamente.
