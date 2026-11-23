# D05 — revisão humana do treinador (2026-11-23)

Clipe D05 (DEVELOPMENT), snap `SNAP-CLIP-1795391543509-4tuqw`, T=0 confirmado em 5,80 s. Registro fora do app: o formulário de reclassificação do staging só aceita Coverage Call e Defensive Front, e o esquema de reconciliação ainda não existe (ver `VQC_SHELL_RECONCILIATION_SPEC.md`). Fonte: declaração do treinador no chat; nenhuma IA nova foi executada.

## Observação humana

| Item | Valor |
|---|---|
| Ataque | azul com shorts amarelos |
| Direção | da direita para a esquerda da tela (`Ataque vai para: Esquerda`, já declarado no staging) |
| Linha ofensiva | 5 OL + 2 TE (um em cada lado), 7 na linha |
| Backfield | QB em shotgun + 1 RB |
| Personnel | 12P (derivado) |
| Receptores | 2 no lado direito do ataque (topo do vídeo): 1 wide e 1 slot |
| Formação pré-snap | 3x1 (3 elegíveis à direita do ataque, 1 à esquerda) |
| Motion | WR do slot vai do topo para baixo (direita para esquerda do ataque), antes do snap |
| Formação no snap | 2x2 após o motion (derivado da contagem) |
| Shell no snap | 2-HIGH; o 1-high inicial é anterior ao motion |

Último quadro antes do movimento da bola: **5,767 s**, indicado pelo treinador no player (1 quadro antes do T=0 de 5,800 s a 30 fps; equivale a ~5,7667 s). Valor informado pelo treinador; não verificado contra PTS do arquivo.

## Leituras dos agentes (intactas)

- Film Tagger: `TRIPS LEFT`, 11P, shotgun, Motion `UNKNOWN`, shell `1-HIGH`; texto livre cita "#9 motioning from SCREEN_TOP to SCREEN_BOTTOM" e 5 OL + 1 TE + 1 WR detached.
- Analista Tático: descrição `2-HIGH`.
- QC da execução ativa: formação contestada, `LOWER_CONFIDENCE`.

## Divergências em relação à revisão humana

- Film Tagger: `TRIPS LEFT` vs elegíveis à direita do ataque; 1 TE vs 2 TE; 11P vs 12P; motion `UNKNOWN` no campo estruturado vs motion observado no texto livre e pelo treinador.
- Shell: `1-HIGH` (Tagger) e `2-HIGH` (Analista) são compatíveis com instantes diferentes (antes e depois do motion). Pelo protocolo, vale o último quadro pré-snap.

## Evidência de apoio (não decisão)

Cliques humanos em `vqc-d05-revisao-validada-002`: pré-snap (-0,77 s) 1 defensor a 13,8 jardas e outro a 8,2; no snap, dois a ~11 jardas. A câmera é transmissão com pan/zoom, então são distâncias aproximadas por quadro.

## Estado

Shell: **2-HIGH, revisado por humano**, observado em 5,767 s (treinador: "já temos 2-high na hora do snap"). D05 deixa de ser `UNKNOWN / CONTESTED` apenas quando o registro formal (com revisor, quadro, justificativa e data) existir.
