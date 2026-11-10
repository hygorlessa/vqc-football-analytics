import React, { useState, useEffect } from 'react';
import { RefreshCw, Target } from 'lucide-react';
import { VulnerabilityRecord, SnapMaster } from '../../server/types/football';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { resolveRecordOpponent } from '../utils/recordOpponent';
import { CoachCopilotLauncher } from '../components/copilot/CoachCopilotLauncher';
import { Badge, Card, EmptyState, InfoTip, PageHeader, type Tone } from '../components/ui';

const SCALE: { range: string; label: string; tone: string }[] = [
  { range: '17–20', label: 'PRIMARY TARGET', tone: 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100' },
  { range: '13–16', label: 'STRONG TARGET', tone: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100' },
  { range: '9–12', label: 'SECONDARY IDEA', tone: 'border-amber-400/30 bg-amber-500/10 text-amber-100' },
  { range: '5–8', label: 'WATCH LIST', tone: 'border-white/10 bg-white/5 text-slate-300' },
  { range: '0–4', label: 'DO NOT BUILD AROUND', tone: 'border-rose-400/30 bg-rose-500/10 text-rose-100' }
];

const Dots: React.FC<{ value: number }> = ({ value }) => (
  <span className="inline-flex gap-1" aria-hidden="true">
    {[1, 2, 3, 4, 5].map((i) => (
      <span key={i} className={`h-2 w-4 rounded-full ${i <= value ? 'bg-cyan-400' : 'bg-white/10'}`} />
    ))}
  </span>
);

const Factor: React.FC<{ label: string; value: number; tip: string; note?: string }> = ({ label, value, tip, note }) => (
  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
    <div className="flex items-center gap-1 text-xs text-slate-400">
      {label}
      <InfoTip text={tip} />
    </div>
    <div className="mt-1.5 flex items-center justify-between gap-2">
      <Dots value={value} />
      <strong className="text-sm text-white">{value} / 5</strong>
    </div>
    {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
  </div>
);

export const VulnerabilitiesView: React.FC = () => {
  const { t: tr } = useLocale();
  const [vulnerabilities, setVulnerabilities] = useState<VulnerabilityRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  // Only used to know which opponent a card belongs to; a failure just hides the Pigskin buttons.
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  useEffect(() => { api.getSnaps().then(setSnaps).catch(() => setSnaps([])); }, []);

  useEffect(() => {
    loadVulns();
  }, []);

  const loadVulns = async () => {
    try {
      setLoading(true);
      const data = await api.getVulnerabilities();
      setVulnerabilities(data);
    } catch (err) {
      console.error('Failed to load vulnerabilities:', err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-950 text-sm text-slate-400">
        <RefreshCw className="mr-2 h-5 w-5 animate-spin text-cyan-300" />
        {tr('Calculating Vulnerability Priority Scores (VPS)...')}
      </div>
    );
  }

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={tr('Vulnerabilities')}
          subtitle={tr('Where the opponent can be beaten, ranked from the best target to the weakest')}
          actions={<Badge tone="neutral">{fill(tr('Targets: {n}'), { n: vulnerabilities.length })}</Badge>}
        />

        <Card>
          <div className="mb-3 flex items-center gap-1 text-sm font-medium text-white">
            {tr('How the score works')}
            <InfoTip text={tr('VPS (0–20) = Frequency + Confidence + Inducibility + Exploitability, each from 1 to 5.')} />
          </div>
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
            {SCALE.map((s) => (
              <div key={s.range} className={`rounded-xl border p-2.5 ${s.tone}`}>
                <strong className="block text-base">{s.range}</strong>
                <span className="text-xs">{tr(s.label)}</span>
              </div>
            ))}
          </div>
        </Card>

        {vulnerabilities.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Target className="h-10 w-10" />}
              title={tr('No vulnerabilities found yet')}
              hint={tr('Validate plays from the opponent film so the engine can find where they can be beaten.')}
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {vulnerabilities.map((v) => {
              const isPrimary = v.priority === 'PRIMARY GAME PLAN TARGET';
              const isStrong = v.priority === 'STRONG TARGET';
              const isProvisional = v.isProvisional || v.priority === 'PROVISIONAL VPS';
              const priorityTone: Tone = isPrimary ? 'accent' : isStrong ? 'success' : isProvisional ? 'warning' : 'neutral';

              return (
                <Card key={v.vulnerabilityId}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span>
                          {tr('TRIGGER CONTEXT:')} <strong className="text-white">{v.triggerContext}</strong>
                        </span>
                        <Badge tone={isProvisional ? 'warning' : 'success'}>
                          {isProvisional ? tr('Provisional (generic rule library)') : tr('Validated opponent film evidence')}
                        </Badge>
                      </div>
                      <h3 className="mt-1 text-base font-semibold text-white">{fill(tr('Target: {t}'), { t: v.playerOrStructure })}</h3>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-semibold text-white">
                        {v.vps}
                        <span className="text-sm font-normal text-slate-400"> / 20</span>
                      </div>
                      <Badge tone={priorityTone}>{tr(v.priority)}</Badge>
                    </div>
                  </div>

                  <div className="mt-4 space-y-1.5 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300">
                    <div>
                      <span className="text-slate-500">{tr('Observed Opponent Evidence:')}</span> {v.observedBehavior}
                    </div>
                    <div>
                      <span className="text-slate-500">{tr('Conflict Assessment:')}</span>{' '}
                      <strong className="text-white">{v.conflictCreated}</strong>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-400">
                      <span>{fill(tr('Sample: {n}'), { n: v.sampleN })}</span>
                      {v.opponentEvidence && (
                        <span>
                          {tr('Observed Breakdowns on Film:')} <strong className="text-white">{v.opponentEvidence.observedBreakdowns}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Factor label={tr('Frequency')} value={v.frequency1to5} tip={tr('How often this weakness shows up on film.')} />
                    <Factor label={tr('Confidence')} value={v.confidence1to5} tip={tr('How sure we are, given the sample and its quality.')} />
                    <Factor
                      label={tr('Inducibility')}
                      value={v.inducibility1to5}
                      tip={tr('How easily we can make the opponent get into this situation.')}
                      note={fill(tr('Film: {o} · Rule: {r}'), { o: v.observedInducibility1to5 ?? 'N/A', r: v.theoreticalInducibility1to5 ?? v.inducibility1to5 })}
                    />
                    <Factor
                      label={tr('Exploitability')}
                      value={v.exploitability1to5}
                      tip={tr('How much we gain when the opponent falls into it.')}
                      note={fill(tr('Film: {o} · Rule: {r}'), { o: v.observedExploitability1to5 ?? 'N/A', r: v.theoreticalExploitability1to5 ?? v.exploitability1to5 })}
                    />
                  </div>

                  {resolveRecordOpponent(v, snaps) && v.primaryAttack && (
                    <div className="mt-3 flex justify-end">
                      <CoachCopilotLauncher opponent={resolveRecordOpponent(v, snaps)} question={fill(tr('What is {term}?'), { term: v.primaryAttack })} />
                    </div>
                  )}

                  <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/10 pt-4 lg:grid-cols-3">
                    <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                      <span className="mb-1 block text-xs font-medium text-slate-400">{tr('1. HOW TO INDUCE IT:')}</span>
                      <p className="text-sm text-slate-200">{v.inductionMethod}</p>
                    </div>
                    <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-3">
                      <span className="mb-1 block text-xs font-medium text-cyan-300">
                        {v.ruleLibrarySuggestion
                          ? fill(tr('2. PRIMARY ATTACK (rule {r}):'), { r: v.ruleLibrarySuggestion.ruleId })
                          : tr('2. PRIMARY ATTACK:')}
                      </span>
                      <p className="text-sm font-medium text-slate-100">{v.primaryAttack}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-3">
                      <span className="mb-1 block text-xs font-medium text-emerald-300">{tr('3. COUNTER DEFENSIVE ANSWER:')}</span>
                      <p className="text-sm text-slate-200">{v.counter}</p>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
