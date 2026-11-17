# Como contribuir com o VQC

Este repositório é privado. Antes de tocar em código, leia [AGENTS.md](AGENTS.md) (restrições inegociáveis: custos, privacidade, HOLDOUT, evidências) e [docs/VQC_COLLABORATION.md](docs/VQC_COLLABORATION.md) (protocolo de escritor único e handoff). Estado do projeto: [docs/VQC_STATUS.md](docs/VQC_STATUS.md).

## Regras de ouro

1. **Nunca faça push direto na `main`.** O plano gratuito do GitHub não consegue bloquear isso, então é regra de conduta: todo trabalho entra por Pull Request.
2. **Uma pessoa (ou agente) escreve em cada branch por vez.** Para trabalho paralelo, use outra branch ou worktree.
3. **O dono do repositório (`@hygorlessa`) é quem faz o merge.** Quem abre o PR não faz o próprio merge.
4. **Nada de dados reais no Git:** filmes, frames, GOLD, HOLDOUT, bancos locais, `.env`, tokens, pesos de modelo. Vão em armazenamento privado combinado com o dono.
5. **Nada que gere custo** (Vertex AI, Gemini, GCP/GCS pago, deploy) sem autorização explícita do dono.

## Fluxo

```powershell
git fetch origin
git switch -c feat/<assunto-curto> origin/main   # ou fix/, docs/, chore/
# ... altere, teste, commite ...
git push -u origin feat/<assunto-curto>
gh pr create --fill                               # ou pela interface web
```

- **Nome da branch:** `feat/`, `fix/`, `docs/`, `chore/` + assunto curto em minúsculas. Agentes de IA usam o mesmo prefixo.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/), por exemplo `fix(detector): ...`. Pode ser em português ou inglês, mas seja consistente dentro do PR.
- **PR pequeno e com escopo claro.** Sem refatorações laterais. Preencha o template.
- **Merge por squash**, e a branch é apagada depois.
- Se o PR ficar para trás da `main`, faça rebase/merge da `main` na sua branch. Nunca force-push para resolver conflito em branch que outra pessoa usa.

## Antes de abrir o PR

Node.js 22+ e npm. Detalhes de ambiente em [docs/setup.md](docs/setup.md).

```powershell
npm ci
npm run lint
npm test
npm run build
```

O CI (`vqc-verify`) roda esses passos em todo PR. Mudou visão computacional? Rode também os testes Python descritos no AGENTS.md. CI verde com dados sintéticos **não** prova precisão tática em vídeo real. Diga no PR o que foi testado e o que não foi.

## Áreas sensíveis (o dono revisa obrigatoriamente)

Contratos em `shared/`, `firestore.rules`, `server/ai/` e `server/config/`, `validation/`, `.github/`, `ops/` e `infra/`. Veja [.github/CODEOWNERS](.github/CODEOWNERS).

## Acesso

Quem recebe acesso entra como colaborador do repositório e deve ter 2FA ativo. Dados reais de desenvolvimento não vêm com o repositório: peça ao dono.
