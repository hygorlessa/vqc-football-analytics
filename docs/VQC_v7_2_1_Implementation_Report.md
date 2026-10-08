# VQC 7.2.1 — Implementação e auditoria de regressão

**Data:** 08/10/2026  
**Origem:** ZIP completo VQC 7.2.0 e patch 7.1.1→7.2.0.  
**Resultado:** versão de desenvolvimento melhorada e empacotada; **ainda não certificada para produção**.

## Entregas implementadas

1. **Integridade:** geração reprodutível do `sourceTreeSha256`, comando independente `npm run release:verify`, manifesto SHA-256 por arquivo e varredura de segredos no empacotamento.
2. **Conhecimento externo:** normalizadores para metadados de seis fontes; validação em runtime de IDs, domínio, modalidade, direitos, capacidades, rótulos, geometrias, duplicatas e anotações. Reporta registros aceitos, filtrados, rejeitados e motivos. Dados brutos licenciados não são redistribuídos.
3. **RAG restrito dos agentes:** biblioteca JSONL local opt-in, recuperação limitada por relevância e regras de licenciamento, suporte aos quatro agentes visuais e agentes especialistas. Prompt de inferência não recebe mídia de terceiros nem transcrições originais; conhecimento externo jamais entra em `SnapMaster` ou nos denominadores de tendências.
4. **Advance Scout:** resumo determinístico de snaps auditados, amostras, classificação por situação e relatórios que não chamam ocorrência isolada de tendência. Endpoint `GET /api/agents/advance-scout/brief` e análise opcional `POST /api/agents/advance-scout/analyze`.
5. **Special Teams:** resumo de registros com QC validado, tempos calculados somente quando medidos, amostras e inferência opcional em endpoints equivalentes. Reivindicações de modelo precisam citar IDs reais; declarações de tendência exigem cinco evidências diferentes.
6. **Vídeos externos à plataforma:** ferramenta FFmpeg/ffprobe recebe MP4/MOV/MKV/WebM locais, extrai quadros do pré-snap ao fim da jogada e gera manifesto com timestamps, clamps e SHA-256. Não depende de login VQC; não faz scout automático sem modelo de visão autorizado.
7. **Benchmark comparativo:** ferramenta avalia gabaritos humanos e resultados de duas versões nos mesmos snap IDs, apresentando cobertura, acurácia condicional, abstenção e confusões por campo.

## Evidências de teste

- Suite offline reexecutada após alterações: **33 testes executados, 33 aprovados, 0 falhas**. Duas suítes legadas não executadas por ausência de `zod`/`xlsx`.
- Video sintético de 8 segundos: 2 jogadas, 22 imagens geradas (12 + 10) e frame clamp perto do término; depois da correção, extração concluída.
- Imports sintéticos das 6 fontes: 7 registros aceitos, 2 deliberadamente rejeitados, 2 filtrados. Teste de entrada limpa aprovado.
- Benchmark com 4 exemplos sintéticos retornou resultados e confusões coerentes. **Não representa desempenho esportivo ou treinamento real.**
- Empacotamento e hashes devem ser checados no artefato entregue usando `npm run release:verify`.

## Pendências bloqueadoras

- Dependências NPM indisponíveis; `npm run lint`, `npm test` padrão e `npm run build` não puderam ser concluídos. Foram feitas verificações de sintaxe e testes independentes, mas **não substituem CI completo**.
- Não há aqui filmes reais de benchmark, fontes completas autorizadas, acesso Vertex/GCP ou deploy operacional. Portanto não foi possível provar melhoria estatística de classificação, fine-tuning, acesso remoto do vídeo ou serviço de agentes em produção.
- Os adaptadores de tracking/MUVY/Sports-1M aceitam anotações estruturadas exportadas em JSONL; formatos originais diversos precisam passar por exportadores específicos e conferência de schema antes da ingestão completa.
- As restrições de uso do VideoNet e SportR, e os direitos da mídia das demais fontes, continuam obrigatórias. Os exemplos desses datasets só são permitidos na seleção offline de pesquisa, não no prompt de produção por padrão.

## Uso essencial

```bash
npm ci
npm run lint && npm test && npm run build
npm run curriculum:normalize -- --big-data-bowl-plays /dados/plays.csv --videonet-jsonl /dados/vn.jsonl --sportr-jsonl /dados/sr.jsonl --football-tracking-jsonl /dados/tracking.jsonl --muvy-jsonl /dados/muvy.jsonl --sports1m-jsonl /dados/sports1m.jsonl --out /dados/normalizados.jsonl
npm run film:offline -- --video /videos/clip.mp4 --snap-at 2.5,11.2 --out /dados/frames
npm run benchmark:film -- --gold /dados/revisado.jsonl --baseline /dados/v720.jsonl --candidate /dados/v721.jsonl --out /dados/avaliacao.json
npm run package:release
npm run release:verify
```

`VQC_EXTERNAL_CURRICULUM_AUTHORIZED=true` e `VQC_CURRICULUM_STORE_PATH=/caminho/normalizados.jsonl` habilitam recuperação de conhecimento na execução apenas após comprovar direitos de uso. Sem isso, o sistema segue os prompts estáticos existentes. Mais detalhes em `docs/VQC_V7_2_1_VALIDATION_AND_LIMITS.md` e `docs/VQC_V7_2_1_TEST_REPORT.md`.
