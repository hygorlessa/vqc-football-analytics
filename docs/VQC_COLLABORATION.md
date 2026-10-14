# VQC — Protocolo ChatGPT + Codex + Antigravity + GitHub

## Papéis

- **ChatGPT:** desenho de requisitos, análise técnico-tática, aceitação, revisão independente e decisões arquiteturais. Pode usar GitHub quando for o escritor explicitamente designado para a tarefa.
- **Codex no Antigravity:** implementador preferencial **local** para alterações de código, testes e inspeção de diffs; só pode agir dentro das permissões e ferramentas disponíveis no ambiente.
- **Antigravity:** IDE local, terminal, preview e interface de revisão. Não presuma integração autônoma entre os históricos das ferramentas.
- **GitHub:** fonte versionada de código, PRs, revisões, histórico e CI; não substitui teste de precisão em filmes reais.

## Regra de exclusividade (evita conflitos)

Antes de editar, registre no início da tarefa: objetivo, escopo de arquivos, **escritor ativo**, branch/worktree e critérios de aceite.

- Se escritor = Codex local: ChatGPT fornece análise/revisão, **não faz commits remotos concorrentes nos mesmos arquivos/branch**.
- Se escritor = ChatGPT GitHub: pause as alterações locais nos mesmos arquivos, faça sincronização ao fim e valide o HEAD esperado.
- Para tarefas independentes, branches/worktrees separados e PRs; não fazer force-push para apagar conflitos.
- Revisar git status antes e depois. Não usar comandos destrutivos para "limpar" arquivos do usuário, nem alterar credenciais ou vídeos privados.

## Ciclo padrão

1. **Definir o problema:** observação real, contexto, reproduções, escopo excluído, resultado mensurável, critérios de aceite; listar perguntas bloqueadoras somente quando necessárias.
2. **Implementar localmente:** arquivos mínimos, contratos versionados, tratamento de erros fechado, testes positivos e negativos e rastreabilidade.
3. **Testes antes do commit:** npm run lint, npm test, npm run build; Python unit tests quando impactar visão; FFmpeg local quando impactar extração. Não chamar serviços pagos.
4. **Revisão do diff:** comparar com baseline, focar regressões, segurança, identidade, GCS/Firestore, custo, licença, HOLDOUT e conclusões sem evidência.
5. **Publicar:** commit(s) legíveis, push na branch designada, aguardar CI do SHA exato, relatar status; PR quando o marco pedir integração. Deploy/cloud somente com autorização específica.
6. **Handoff:** atualizar docs/VQC_STATUS.md se houver mudança relevante de marco; anexar evidências e limites de validação; passar ao próximo escritor apenas após pull/fast-forward limpo.

## Checklist de aprovação técnico + esportivo

- [ ] Requisito e critérios de aceite documentados; áreas alteradas fora do escopo justificadas.
- [ ] Sem segredos, mídia privada, GOLD ou pesos adicionados ao Git.
- [ ] Sem custos Vertex/GCP, deploy ou treinamento sem aprovação.
- [ ] IDs, SHA, versões, cronologia e referências ao run atuais conferidos.
- [ ] Invariantes de football preservadas (snap confirmado, contagem da formação, temporalidade de motion).
- [ ] Nenhum holdout incorporado a prompts, limiares, testes ou debugging.
- [ ] Testes negativos para dados adulterados, câmera, oclusão e identidade incerta, quando aplicável.
- [ ] Não extrapolar de tests sintéticos para precisão esportiva.
- [ ] Logs do commit correto verificados e working tree preservado.
- [ ] Human coach review obrigatório antes de considerar uma classificação tática como ground truth.

## Handoff que o agente deve devolver

~~~text
Objetivo e escopo:
Escritor ativo e branch:
HEAD anterior -> HEAD final:
Arquivos criados/modificados:
Mudanças de contrato/persistência:
Testes locais executados (comandos e resultados):
CI do SHA final (link/status, se houver):
Evidência real vs sintética:
Limitações, dúvidas, riscos e custo:
Próxima ação e responsável:
~~~

## PowerShell: operação segura para um escritor local

~~~powershell
$git = "$env:LOCALAPPDATA\Programs\Git\cmd\git.exe"
& $git status --short --branch
& $git log -1 --oneline
npm run lint
npm test
npm run build
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" -m unittest discover -s tests -p "test_offline_*.py" -v
& $git diff --check
& $git status --short --branch
~~~

Instalação do Python/FFmpeg, pastas locais e tarefas de longo prazo variam por máquina. Caso executáveis não existam, descreva o bloqueio e não invente validação. Não precisa iniciar npm run dev para validar apenas documentação.

## Convenções para decisões

- Arquivos docs/VQC_STATUS.md e docs/VQC_ARCHITECTURE.md são referência compartilhada; revise-os com base no código.
- Skills em .agents/skills/ descrevem procedimentos reutilizáveis, não resultados obtidos nem permissões automáticas.
- Um agente **não** recebe memória integral da outra conversa por estar ligado à mesma conta; referencie caminhos e commits verificáveis.
