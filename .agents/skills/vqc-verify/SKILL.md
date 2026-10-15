---
name: vqc-verify
description: "Use para validar alterações do VQC com lint TypeScript, testes Node, testes Python offline, FFmpeg e build, sem chamar Vertex ou afirmar precisão esportiva."
---

# VQC Verify — roteiro de QA e CI

Leia AGENTS.md, docs/VQC_STATUS.md e package.json. Use quando o usuário pedir validação, preparação de release, depuração de regressão ou checagem antes de push.

## Procedimento

1. Faça git status --short --branch e git log -1 --oneline. Preserve mudanças locais; não execute reset --hard, clean -fd nem force-push.
2. Identifique os arquivos alterados e respectivos testes. Não esconda suites que falharem.
3. Confirme que Node 22+, npm, ffmpeg/ffprobe estão disponíveis para testes aplicáveis.
4. Rode os comandos, respeitando a ordem:

~~~powershell
npm ci
npm run lint
npm test
npm run build
~~~

5. Se scripts/detect-players-offline.py, scripts/annotate-players-offline.py, server/analytics/visualBenchmark.ts, contratos de frames ou tracking foram tocados, rode:

~~~powershell
& "$env:USERPROFILE\vqc-detector-env\Scripts\python.exe" -m unittest discover -s tests -p "test_offline_*.py" -v
~~~

6. Em alterações de mídia, executar os testes FFmpeg do repositório sem usar vídeos privados como fixture versionada. Não baixar modelos, não executar Vertex, não publicar nem fazer deploy.
7. Execute git diff --check. Confira diff, hashes e formatos de arquivos impactados.
8. Somente ao preparar uma release, execute `npm run release:verify` como verificação de integridade somente leitura. Se falhar, reporte a divergência; não regenere `RELEASE_MANIFEST.json`, não altere hashes e não crie pacote para forçar aprovação.
9. Se houver push: verifique status e logs do GitHub Actions **do SHA exato**. Não confunda conclusão em progresso com aprovação.

## Resultado obrigatório

Reportar: branch, HEAD, working tree clean/dirty, lista de comandos, sucesso/falha e contagens verificadas, testes ignorados por falta de ambiente, GitHub Actions (SHA e URL), riscos e escopo sem validação.

**Não concluir** que o modelo sabe detectar jogadores, prever cobertura ou motion porque testes de software passaram. Testes sintéticos e benchmarks com labels humanos são categorias distintas.
