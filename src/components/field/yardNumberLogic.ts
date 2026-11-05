import type { YardNumberReading } from '../../../server/football/yardNumberReading';

/**
 * Plain-language summary of a yard-number reading for the coach. The reading is a hypothesis: it never changes
 * the marked spacing by itself, it only says whether the painted numbers agree with it.
 */
export function summarizeNumberReading(result: YardNumberReading, markedSpacing: number): { text: string; level: 'info' | 'warn' } {
  const n = result.readings.length;
  if (n === 0) {
    return {
      level: 'warn',
      text: `Não consegui ler números pintados neste frame (localizei ${result.numeralsLocated} marcas parecidas). ` +
        'Eles podem estar pequenos, cobertos por jogadores ou fora das faixas previstas pela sua calibração.'
    };
  }
  const values = result.readings.map(r => r.value).join(', ');
  const seq = result.sequence;
  let verdict = '';
  if (!seq || seq.status === 'WEAK') {
    verdict = ' A sequência lida não fecha com o padrão 10-20-30-40-50-40...: há leituras provavelmente erradas, não use para ajustar nada.';
  } else {
    verdict = seq.status === 'VERIFIED'
      ? ` A sequência fecha com o padrão do campo em ${seq.supportingLines} linhas.`
      : ` A sequência fecha parcialmente (${seq.supportingLines} linhas, ${seq.contradictions} leitura(s) contraditória(s)).`;
    const implied = result.lineSpacingYardsImpliedByNumerals;
    if (implied != null) {
      const rounded = Math.round(implied / 5) * 5;
      verdict += rounded === Math.round(markedSpacing)
        ? ` A distância entre as linhas A e B que você marcou (${markedSpacing} jardas) combina com o espaçamento dos números.`
        : ` Atenção: o espaçamento dos números sugere cerca de ${rounded} jardas entre A e B, mas você marcou ${markedSpacing}. Confira antes de salvar.`;
    }
  }
  const warn = !seq || seq.status === 'WEAK' || (result.lineSpacingYardsImpliedByNumerals != null &&
    Math.round(result.lineSpacingYardsImpliedByNumerals / 5) * 5 !== Math.round(markedSpacing));
  return {
    level: warn ? 'warn' : 'info',
    text: `Li ${n} número(s) pintado(s): ${values}.${verdict} Só o número é lido (não qual metade do campo). Hipótese para você conferir; nada foi salvo.`
  };
}
