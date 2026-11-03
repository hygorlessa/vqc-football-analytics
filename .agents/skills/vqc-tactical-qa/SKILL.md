---
name: vqc-tactical-qa
description: "Use para revisar hipóteses de formação, motion, shift, cobertura, DL/OL, tendências, Special Teams ou Game Plan com evidência temporal e QC independente."
---

# VQC Tactical QA — revisão esportiva sem alucinações

Leia AGENTS.md, docs/VQC_ARCHITECTURE.md, docs/VQC_V7_3_MULTIMODAL_TACTICAL_INTELLIGENCE.md e server/analytics/temporalMotionEvidence.ts. Use esta skill quando uma mudança afeta a interpretação tática ou elegibilidade de estatísticas.

## Ordem de validação

1. **Escopo e fonte:** jogo, unidade, adversário, câmera, snapId, T=0, analysisRunId, evidenceVersion, frames atuais. Sem mídia atual rastreável, não atribuir observações ao adversário.
2. **Geometria:** contar receptores ao redor do center no snap antes de nomear. 3x1/1x3 = TRIPS; 2x2 = DOUBLES; Bunch/Stack/Condensed são modificadores, não uma nova contagem.
3. **Tempo:** distinguir alinhamento inicial, shift pré-snap, motion em andamento no snap e mudanças pós-snap. Duas formações textuais distintas sem trajetória visual não provam motion.
4. **Identidade e câmera:** separar deslocamento de jogador de pan/zoom, deformação por perspectiva, oclusão e mudança de frame. Tracklets/boxes não comprovam camisa ou função tática.
5. **Hipóteses concorrentes:** declarar cobertura, front, conceito de corrida/passe e responsabilidades em níveis apropriados (OBSERVED vs INFERRED vs UNKNOWN); registrar alternativas e que evidência resolveria a dúvida.
6. **Independência:** Film Tagger, Formation Verifier, Tactical Analyst e QC não devem derivar consenso copiando a mesma alegação; validar recensão independente e contradições.
7. **Estatística:** nunca publicar taxas sem denominador conhecido, eligibility por dimensão e snaps auditados. Não transformar uma observação de poucos snaps em tendência causal; respeitar limite de amostra.
8. **Game Plan:** separar fatos observados, hipóteses, regras teóricas, oportunidades provisórias e recomendações revisadas. Não criar YPC, success rate, downs ou resultados inexistentes.

## Testes e proibições

- Regressões úteis: tests/vqc-v731-temporal-motion-evidence.test.ts; testes de formação, scout, claims, film ingest, QC e contraditórios existentes.
- Não editar testes com rótulos reservados nem ajustar thresholds com HOLDOUT. Material externo licenciado é referência de terminologia, não observação do filme.
- Não acionar Vertex pago, trocar configuração de produção nem fazer análise multimodal remota sem autorização.
- Resultado de CV offline, GOLD copiado ou anotações humanas de caixas não podem ser promovidos automaticamente para motion/shift e QC VALIDATED.

## Entrega da auditoria

Para cada claim informar: observação/hipótese, fase/frames, artefato/ID do run, grau de certeza, evidência contraditória, dimensão tática, decisão de QC permitida, contexto ausente e ação de revisão humana. Se não houver observação verificável, marcar INSUFFICIENT/UNKNOWN e não afirmar que a jogada foi classificada corretamente.
