# VQC — Instruções compartilhadas para agentes de engenharia

Este arquivo orienta Codex, Antigravity e qualquer outro agente que trabalhe neste repositório. Leia-o antes de alterar arquivos. Instruções explícitas do usuário, regras de segurança e contratos do código prevalecem sobre qualquer exemplo aqui.

## Missão

VQC (Virtual Quality Control & Advance Scout) analisa vídeos de futebol americano para Film Room, Quality Control, Advance Scout, Special Teams, tendências e Game Plan. **Produzir código funcional não equivale a demonstrar precisão tática.** Jamais invente dados, evidências, estatísticas, jogadores identificados, movimentos, jogadas ou qualidade de classificação.

## Leitura inicial por tarefa

1. Verifique branch, HEAD, arquivos modificados e instruções locais sem descartar trabalho humano: git status --short --branch; git log -1 --oneline.
2. Leia docs/VQC_STATUS.md e docs/VQC_ARCHITECTURE.md. Para colaboração entre agentes, docs/VQC_COLLABORATION.md.
3. Leia o código e os testes que governam o recurso. Documentação histórica pode estar desatualizada; código e testes atuais devem ser inspecionados.
4. Para testes e auditorias especializadas, consulte:
   - .agents/skills/vqc-verify/SKILL.md
   - .agents/skills/vqc-visual-benchmark/SKILL.md
   - .agents/skills/vqc-tactical-qa/SKILL.md

## Restrições inegociáveis

- **Custos:** não chamar Vertex AI, Gemini, GCP/GCS pago, cloud deploy, recursos remotos pagos nem iniciar smoke tests externos sem autorização explícita para custos e ambiente. Comandos npm run lint, npm test, npm run build e testes offline locais são permitidos.
- **Privacidade e direitos:** não fazer upload, download automático, publicação ou commit de filmes privados, frames reais, bancos de dados pessoais, GOLD de jogadores, tokens, credenciais, pesos licenciados ou conteúdo protegido. Dados reais de desenvolvimento ficam fora do Git.
- **HOLDOUT:** nunca usar vídeos, rótulos, anotações, frames ou respostas do conjunto de avaliação reservado para desenvolvimento, exemplos, prompts, thresholds, testes sintéticos, treinamento ou debugging. Se a partição for incerta, **pergunte antes de usar**. Não publicar identificadores/rótulos reservados nas instruções.
- **Evidências:** preservar snapId, evidenceVersion, analysisRunId, origem/hash SHA-256 e referências temporais. Não misturar runs nem inferir PTS real de instantes de seek FFmpeg.
- **Tática:** confirmação humana de T=0 quando exigida; 3x1/1x3 = TRIPS, 2x2 = DOUBLES/2x2; Bunch/Stack/Condensed são modificadores e não substituem a contagem geométrica. O rótulo de formação é distinto de motion/shift. Câmera, oclusão e cortes podem produzir movimento aparente.
- **Motion:** coordenadas ou narrativas geradas por IA são hipóteses. Não aprovar motion, shift, Jet ou Orbit sem evidência temporal independente e revisão humana. Use UNKNOWN/CONTESTED/INSUFFICIENT quando couber. Copiar caixas entre frames **não** prova ausência de motion.
- **Qualidade das conclusões:** não transformar boxes em identidade confirmada, tracklets em atletas reconhecidos nem confiança de modelo em confiança tática; não imputar "nenhum jogador" quando o detector não produz caixas. Estatísticas exigem denominador, amostra, contexto e evidências rastreáveis.
- **Persistência:** scripts offline de detecção/anotação/benchmark não podem gravar automaticamente em Film Tagger, RawObservations, SnapMaster, Firestore, GCS, QC, Tendency ou Game Plan. Mudanças de contrato exigem testes regressivos específicos e revisão.
- **Licenças:** verificar condições de vídeos, datasets, modelos ONNX, pesos e dependências antes de importação ou distribuição. Nunca baixar ou instalar pesos automaticamente como efeito colateral.

## Fluxo de colaboração (evitar conflitos Codex × ChatGPT)

- **Um escritor por branch/worktree/arquivo de cada vez.** Quando Codex implementar localmente, ChatGPT não deve editar os mesmos arquivos no GitHub. Quando ChatGPT editar a branch remota, Codex deve pausar sua edição nesses caminhos até sincronizar.
- Para tarefas concorrentes, use branches/worktrees separados e PRs, sem compartilhar um working tree mutável. Nunca force-push ou sobrescreva um arquivo divergente para contornar conflitos.
- Faça mudanças pequenas, delimitadas e testáveis. Não faça refatorações laterais, deploys, migrações de dados ou mudanças de produto que não fazem parte do escopo aprovado.
- Antes de publicar: informe diff e arquivos alterados, testes executados, lacunas e riscos. Não faça commit/push quando o usuário tiver solicitado apenas proposta/revisão.
- Não declare CI verde sem verificar o run do commit exato. CI com dados sintéticos não prova precisão em imagens reais.
- Não presuma que Codex e ChatGPT compartilham automaticamente memória ou contexto de conversas. Escreva decisões duradouras na documentação e referencie commits verificáveis.

## Verificação padrão

Node.js 22+, npm e ffmpeg/ffprobe para testes com vídeo.

~~~powershell
npm ci
npm run lint
npm test
npm run build
~~~

Os testes Python de visão computacional exigem ambiente virtual local com Python 3.11, opencv-python-headless e numpy, já documentado em docs/VQC_7_3_2_PHASE2C_LOCAL_DETECTOR.md.

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" -m unittest discover -s tests -p "test_offline_*.py" -v
~~~

Execute subconjuntos relevantes durante o desenvolvimento, depois a matriz completa antes de propor merge. Falhas devem ser relatadas com comando, ambiente e erro, não escondidas.

## Convenções de implementação

- TypeScript/React/Node seguem package.json e tsconfig.json; Python offline reside em scripts/ e testes em tests/.
- Contratos estruturados (Zod, formatos versionados, IDs, hashes, fase temporal e estados de revisão) devem falhar fechados e manter compatibilidade explícita com dados legados quando necessário.
- Para alteração de esquema, escreva testes de entradas inválidas, reordenação, hashes adulterados, identidade ambígua, oclusão/câmera e casos negativos.
- Identifique nitidamente: IMPLEMENTADO, TESTADO COM MATERIAL SINTÉTICO, VALIDADO POR TREINADOR e HOMOLOGADO EM VÍDEO REAL — não confunda esses níveis.

## Entrega de cada tarefa

Descreva: objetivo; arquivos alterados; mudanças de contrato; testes realmente executados e respectivos resultados; limitações; custos/serviços externos utilizados; branch/commit; próximos passos. Consulte docs/VQC_COLLABORATION.md para um modelo de handoff.
