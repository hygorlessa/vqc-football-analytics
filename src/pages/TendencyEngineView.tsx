import React, { useState, useEffect } from 'react';
import { FlaskConical, RefreshCw, Search, Sparkles, TrendingUp } from 'lucide-react';
import { TendencyRecord, SnapMaster } from '../../server/types/football';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { resolveRecordOpponent } from '../utils/recordOpponent';
import { CoachCopilotLauncher } from '../components/copilot/CoachCopilotLauncher';
import { Badge, Button, Card, CardHeader, EmptyState, InfoTip, PageHeader, type Tone } from '../components/ui';

const STRENGTH_FILTERS: { value: string; label: string }[] = [
  { value: 'ALL', label: 'All Strengths' },
  { value: 'STRONG TENDENCY', label: 'Strong Tendency Only' },
  { value: 'TENDENCY CANDIDATE', label: 'Candidate Only' },
  { value: 'CONTEXT / BASELINE', label: 'Baseline Context' }
];

const CONDITION_FIELDS: { value: string; label: string }[] = [
  { value: 'formationFamily', label: 'Formation family' },
  { value: 'offensivePersonnel', label: 'Offensive personnel' },
  { value: 'downBucket', label: 'Down' },
  { value: 'distanceBucket', label: 'Distance' },
  { value: 'situationBucket', label: 'Situation' },
  { value: 'motion', label: 'Motion' },
  { value: 'fieldZone', label: 'Field zone' },
  { value: 'hash', label: 'Hash' }
];

const OUTCOME_FIELDS: { value: string; label: string }[] = [
  { value: 'coverage', label: 'Coverage call' },
  { value: 'front', label: 'Defensive front' },
  { value: 'pressureType', label: 'Pressure type' }
];

const fieldClass =
  'min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60';

const STRENGTH_LABELS: Record<string, string> = {
  'STRONG TENDENCY': 'Strong tendency',
  'TENDENCY CANDIDATE': 'Candidate',
  'CONTEXT / BASELINE': 'Baseline context'
};
const strengthLabel = (s: string): string => STRENGTH_LABELS[s] ?? s;

const strengthTone = (s: string): Tone => (s === 'STRONG TENDENCY' ? 'success' : s === 'TENDENCY CANDIDATE' ? 'accent' : 'neutral');

export const TendencyEngineView: React.FC = () => {
  const { t: tr } = useLocale();
  const [tendencies, setTendencies] = useState<TendencyRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filterStrength, setFilterStrength] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  // Only used to know which opponent a card belongs to; a failure just hides the Pigskin buttons.
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  useEffect(() => { api.getSnaps().then(setSnaps).catch(() => setSnaps([])); }, []);

  // Custom Pattern Lab State (Section 63)
  const [labCondField, setLabCondField] = useState<string>('formationFamily');
  const [labCondValue, setLabCondValue] = useState<string>('TRIPS');
  const [labOutField, setLabOutField] = useState<string>('coverage');
  const [labOutValue, setLabOutValue] = useState<string>('COVER 3 SKY');
  const [labResult, setLabResult] = useState<any>(null);
  const [evaluatingLab, setEvaluatingLab] = useState<boolean>(false);

  useEffect(() => {
    loadTendencies();
  }, []);

  const loadTendencies = async () => {
    try {
      setLoading(true);
      const data = await api.getTendencies();
      setTendencies(data);
    } catch (err) {
      console.error('Failed to load tendencies:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleRunLab = async () => {
    try {
      setEvaluatingLab(true);
      const res = await api.evaluatePatternLab({
        conditionField: labCondField,
        conditionValue: labCondValue,
        outcomeField: labOutField,
        outcomeValue: labOutValue
      });
      setLabResult(res);
    } catch (err) {
      console.error('Pattern Lab error:', err);
    } finally {
      setEvaluatingLab(false);
    }
  };

  const filteredTendencies = tendencies.filter((t) => {
    if (filterStrength !== 'ALL' && t.strength !== filterStrength) return false;
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      return (
        t.scoutStatement.toLowerCase().includes(term) ||
        t.primaryValue.toLowerCase().includes(term) ||
        t.primaryDimension.toLowerCase().includes(term)
      );
    }
    return true;
  });

  const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-950 text-sm text-slate-400">
        <RefreshCw className="mr-2 h-5 w-5 animate-spin text-cyan-300" />
        {tr('Loading tendencies...')}
      </div>
    );
  }

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={tr('Tendency Engine')}
          subtitle={tr('Patterns the opponent repeats, with the sample behind each one so you know how far to trust it')}
        />

        {/* Pattern Lab */}
        <Card>
          <CardHeader
            icon={<FlaskConical className="h-5 w-5" />}
            title={tr('Test your own idea')}
            subtitle={tr('Pick a situation and a call, and see how often the opponent really does it on film.')}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-400">{tr('When this happens')}</span>
              <select value={labCondField} onChange={(e) => setLabCondField(e.target.value)} className={fieldClass}>
                {CONDITION_FIELDS.map((f) => (
                  <option key={f.value} value={f.value}>{tr(f.label)}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Value')}</span>
              <input
                type="text"
                value={labCondValue}
                onChange={(e) => setLabCondValue(e.target.value)}
                className={fieldClass}
                placeholder="TRIPS, 11P, 3RD, RED ZONE"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-400">{tr('The opponent answers with')}</span>
              <select value={labOutField} onChange={(e) => setLabOutField(e.target.value)} className={fieldClass}>
                {OUTCOME_FIELDS.map((f) => (
                  <option key={f.value} value={f.value}>{tr(f.label)}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Value')}</span>
              <input
                type="text"
                value={labOutValue}
                onChange={(e) => setLabOutValue(e.target.value)}
                className={fieldClass}
                placeholder="COVER 3 SKY, OVER, 5-MAN"
              />
            </label>
          </div>
          <div className="mt-4 flex justify-end">
            <Button variant="primary" onClick={handleRunLab} disabled={evaluatingLab} icon={<Sparkles className="h-4 w-4" />}>
              {evaluatingLab ? tr('Computing...') : tr('Test this idea')}
            </Button>
          </div>

          {labResult && (
            <div className="mt-5 space-y-4 rounded-2xl border border-white/10 bg-slate-950/50 p-4 sm:p-5" aria-live="polite">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 text-sm font-semibold text-white">{labResult.scoutNote}</p>
                <div className="flex flex-wrap gap-2">
                  <Badge tone={strengthTone(labResult.strength)}>{tr(strengthLabel(labResult.strength))}</Badge>
                  <Badge tone={labResult.actionable === 'YES' ? 'success' : 'neutral'}>
                    {labResult.actionable === 'YES' ? tr('Worth acting on') : tr('Not enough to act on')}
                  </Badge>
                </div>
              </div>
              <Stats
                tr={tr}
                items={[
                  { label: tr('Plays that fit'), value: `${labResult.matchingN} / ${labResult.comparableN}`, tip: tr('Plays with this outcome, out of all comparable plays in the situation.') },
                  { label: tr('How often'), value: pct(labResult.rate, 1), tip: tr('Share of comparable plays where the opponent did this.') },
                  { label: tr('Compared to normal'), value: `${labResult.lift}x`, hint: fill(tr('normal is {b}'), { b: pct(labResult.baselineRate) }), tip: tr('Lift: how many times more often than the opponent does it overall. 1x means no difference.') },
                  { label: tr('Pattern score'), value: `${labResult.score} / 100`, tip: tr('Combines sample size, rate and lift. Higher is more reliable.') }
                ]}
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Block title={tr('RECOMMENDED ATTACK:')} tone="accent">{labResult.primaryAttack}</Block>
                <Block title={tr('EXPECTED DEFENSIVE ANSWER & COUNTER:')} tone="success">{labResult.counter}</Block>
              </div>
            </div>
          )}
        </Card>

        {/* Filters */}
        <div className="flex flex-col gap-3">
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label={tr('Search tendencies')}
              placeholder={tr('Search tendencies (e.g. 3rd & 7+, Cover 3, Over)...')}
              className={`${fieldClass} pl-9`}
            />
          </div>
          <div role="group" aria-label={tr('Filter by strength')} className="flex flex-wrap gap-2">
            {STRENGTH_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={filterStrength === f.value}
                onClick={() => setFilterStrength(f.value)}
                className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-medium transition-colors ${
                  filterStrength === f.value
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {tr(f.label)}
              </button>
            ))}
          </div>
        </div>

        <p className="text-sm text-slate-400">
          {fill(tr('{n} tendencies shown'), { n: filteredTendencies.length })}
        </p>

        {filteredTendencies.length === 0 ? (
          <Card>
            <EmptyState
              icon={<TrendingUp className="h-10 w-10" />}
              title={tr('No tendencies match')}
              hint={tr('Change the filter or the search, or validate more plays so the engine has a sample to work with.')}
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {filteredTendencies.map((tend) => (
              <Card key={tend.tendencyId}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium uppercase tracking-wide text-cyan-300">{tend.primaryDimension}</div>
                    <h3 className="mt-1 text-base font-semibold text-white">{tend.scoutStatement}</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={strengthTone(tend.strength)}>{tr(strengthLabel(tend.strength))}</Badge>
                    <Badge tone="warning">{fill(tr('Score {s}/100'), { s: tend.score })}</Badge>
                  </div>
                </div>

                <div className="mt-4">
                  <Stats
                    tr={tr}
                    items={[
                      { label: tr('Plays that fit'), value: `${tend.numeratorN} / ${tend.denominatorN}`, tip: tr('Plays with this outcome, out of all comparable plays in the situation.') },
                      { label: tr('How often'), value: pct(tend.rate, 1) },
                      { label: tr('Normal rate'), value: pct(tend.baselineRate, 1), hint: `${tend.baselineN}/${tend.baselineTotal}`, tip: tr('How often the opponent does this overall, in any situation.') },
                      { label: tr('Compared to normal'), value: `${tend.lift}x`, tip: tr('Lift: how many times more often than the opponent does it overall. 1x means no difference.') }
                    ]}
                  />
                </div>

                {resolveRecordOpponent(tend, snaps) && tend.primaryValue && (
                  <div className="mt-3 flex justify-end">
                    <CoachCopilotLauncher opponent={resolveRecordOpponent(tend, snaps)} question={fill(tr('What is {term}?'), { term: tend.primaryValue })} />
                  </div>
                )}

                {tend.primaryAttack && (
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Block title={tr('GAME PLAN ATTACK:')} tone="accent">{tend.primaryAttack}</Block>
                    <Block title={tr('COUNTER / ADJUSTMENT:')} tone="success">{tend.counter || tr('Monitor adjustment.')}</Block>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const Stats: React.FC<{
  tr: (s: string) => string;
  items: { label: string; value: string; hint?: string; tip?: string }[];
}> = ({ items }) => (
  <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    {items.map((it) => (
      <div key={it.label} className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
        <dt className="flex items-center gap-1 text-xs text-slate-400">
          {it.label}
          {it.tip && <InfoTip text={it.tip} />}
        </dt>
        <dd className="mt-1 text-lg font-semibold text-white">
          {it.value}
          {it.hint && <span className="ml-1.5 text-xs font-normal text-slate-400">{it.hint}</span>}
        </dd>
      </div>
    ))}
  </dl>
);

const Block: React.FC<{ title: string; tone: 'accent' | 'success'; children: React.ReactNode }> = ({ title, tone, children }) => (
  <div className={`rounded-xl border p-3 ${tone === 'accent' ? 'border-cyan-400/20 bg-cyan-500/5' : 'border-emerald-400/20 bg-emerald-500/5'}`}>
    <strong className={`mb-1 block text-xs font-medium ${tone === 'accent' ? 'text-cyan-300' : 'text-emerald-300'}`}>{title}</strong>
    <p className="text-sm text-slate-200">{children}</p>
  </div>
);
