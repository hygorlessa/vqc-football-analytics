# P7-G10.4 — Formação detalhada na revisão do treinador

Estado: IMPLEMENTADO NA BRANCH DE DESENVOLVIMENTO, NÃO HOMOLOGADO OU IMPLANTADO.

## Interface
O componente `FormationOntologyReviewPanel` foi incorporado ao painel de referência humana, **sem substituir** os controles legados. Permite registrar direção ofensiva, contagem de ameaças por lado, TEs attached, wings/H, detached, bunch/stack, espaçamento, tipo de backfield, personnel quando observado, frame de evidência e termo de playbook opcional. Um termo ambíguo permanece uma hipótese.

## Persistência segregada
A coleção nova `formationOntologyDevelopmentAnnotations` é exclusivamente append-only e destinada a DEVELOPMENT. Não altera `coachFormationReferences`, `SnapMaster`, saídas dos agentes, QC ou analytics. Os endpoints são autenticados, vinculam proprietário/snap e verificam T=0, versão da evidência, analysisRunId e frames na transação.

**O POST permanece desabilitado por padrão.** Só será habilitado numa implantação de staging autorizada, com `VQC_P7G104_DEVELOPMENT_WRITES=true` e `GCP_PROJECT_ID=analise-de-videos-vqc-staging` (ou projeto demo explicitamente permitido). Não ativar essa variável no ambiente de produção. O frontend deve informar o bloqueio de gravação quando a API retornar 403.

## Portões de validação antes de ativação
- Executar lint e testes TypeScript, incluindo `vqc-p7g104-*.test.ts`.
- Executar testes de integração de UI com navegador e Firestore Emulator, além de suíte completa com FFmpeg disponível.
- Auditar o escopo do banco/índices, autenticação e regras de segurança no staging.
- Validar manualmente o fluxo com dados sintéticos e sem consultar GOLD/HOLDOUT.
- Preservar a separação entre confirmação humana de frame e acurácia dos classificadores.

A correção portátil do FFmpeg é mantida em `ops/vqc-remote-control`. Enquanto o runner permanecer indisponível, não declarar o projeto homologado nem fazer merge/deploy.
