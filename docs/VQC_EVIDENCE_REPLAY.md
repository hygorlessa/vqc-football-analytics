# Reprodução temporal por evidências — protótipo local

Branch codex/evidence-field-replay, dependente de codex/field-census-wiring (#156) e da reconciliação (#155).

Implementado: contrato FieldReplaySchema e sampler binário replayAt, prévia importável localmente no Film Room ligada a videoCurrentTime. Identificação por snap/run/evidenceVersion impede importar sequência de outra execução. A referência é fixa na bola do snap; cada quadro declara hash, segmento de câmera e calibração. Não há reancoragem na bola em movimento. Mudanças de segmento, oclusão, saída da sequência e intervalos acima de 0,2 s interrompem interpolação. Interpolação linear é apenas uma aproximação visual entre observações próximas, não evidência nova.

O importador valida a estrutura, não certifica hashes contra o vídeo nem verifica geometricamente a calibração declarada. O rótulo HUMAN_REVIEWED no arquivo é uma declaração do produtor. Este protótipo não deve ser promovido como reconstrução certificada. Não há persistência, upload nem classificação automática de motion. A prévia não calcula trajetórias a partir de texto livre.

D05 DEVELOPMENT: referência local vqc-d05-revisao-validada-002 tem observações em 5.033333, 5.8 e 7.3 s, 22 marcadores por quadro. Identidade UNCONFIRMED e IDs locais não estabelecem correspondência temporal. Não converter esses marcadores diretamente em rastros contínuos. O intervalo entre amostras excede a janela de interpolação.

Para completar D05: extrair sequência densa com PTS e hashes do vídeo autorizado; marcar ground-contact dos atletas (não projetar TORSO_CENTER como pés); estimar calibração por quadro no mesmo sistema de referências físicas, revisando pan/zoom e segmentando cortes; associar tracklets e revisar trocas de identidade/oclusões; converter para coordenadas fixas do campo; medir erro contra marcações independentes e renderizar lado a lado com vídeo. A bola exige trilha própria e nunca desloca a origem após o snap. Detecção/rastreamento locais existentes são candidatos offline, sem promoção automática a fato tático. Não usar os contratos GOLD de benchmark como autorização de publicação.

Validação inicial sintética: três testes de amostragem, interpolação limitada, oclusões, cortes, lacunas e rejeição de tempos/IDs inválidos; lint aprovado. Nenhuma validação real da animação completa ocorreu. Sem chamadas Vertex, build ou deploy.

## Rejeição humana de rastros e gate diagnóstico

A revisão do D05 relatou falhas posteriores de continuidade de C03/C12 (caixas estacionárias apesar do movimento dos atletas) e expansão/fusão a partir do quadro195. O treinador confirmou que toda a inicialização dos22 jogadores estava correta. A exclusão global aplicada inicialmente foi ampla demais e foi supersedida: preservar a inicialização e todos os dados brutos, localizar e corrigir apenas os segmentos problemáticos. O início preciso da falha de C03/C12 ainda não foi marcado. O retorno técnico do ROI sozinho não prova continuidade de identidade. A marcação de contato no solo para C04 no quadro189 não confirma identidade e não reinicializa automaticamente um rastro.

`shared/trackingQuality.ts` avalia propostas contra detecções independentes do mesmo quadro: rejeição humana explícita de um quadro prevalece somente nesse quadro; caixas que contêm várias pessoas e rastros disputando a mesma detecção ficam ambíguos, com geometria nula. Sem apoio não há posição utilizável. O consumidor offline distingue ausência de detecções para um quadro (`NOT_EVALUATED`) de uma avaliação sem apoio (`UNSUPPORTED`). Os resultados privados ficam fora do Git.

Uma única pessoa detectada só permite `SUPPORTED_CANDIDATE`, nunca aprovação de identidade ou animação. O gate está ligado ao diagnóstico offline; não implementa recuperação de jogadores nem certificação do importador de replay. O rastreador óptico existente ainda não sustenta a jogada completa. A expansão de caixas após repetidos envelopes alinhados aos eixos foi investigada com uma variante local; corrigir esse efeito geométrico não resolve a captura de textura do gramado nem fusões de atletas. Esses casos exigem detecção independente e revisão da associação/reinicialização.

A visualização atual preserva todas as caixas disponíveis e mostra os diagnósticos por quadro. Falta de detecção independente é NAO AVALIADO, sem ocultação automática. Caixa inicial correta e observação posterior defeituosa são registros distintos; um não apaga o outro. Os segmentos suspeitos não recebem aprovação automática para animação.
