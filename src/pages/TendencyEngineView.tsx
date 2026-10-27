import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  FlaskConical,
  Filter,
  ArrowRight,
  Sparkles,
  Info,
  RefreshCw,
  Search
} from 'lucide-react';
import { TendencyRecord, SnapMaster } from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';

export const TendencyEngineView: React.FC = () => {
  const {t: tr}=useLocale();
  const [tendencies, setTendencies] = useState<TendencyRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filterStrength, setFilterStrength] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');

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

  return (
    <div className="flex-1 p-6 bg-slate-950 text-slate-200 overflow-y-auto font-mono space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-4 rounded-lg">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-emerald-400" />
            {tr("Automated Tendency Search Engine (V5)")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Conditional Rate • Baseline Rate • Lift • V5 Pattern Score • Identifiable Denominators
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Strength Filter */}
          <select
            value={filterStrength}
            onChange={(e) => setFilterStrength(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="ALL">{tr("All Strengths")}</option>
            <option value="STRONG TENDENCY">{tr("Strong Tendency Only")}</option>
            <option value="TENDENCY CANDIDATE">{tr("Candidate Only")}</option>
            <option value="CONTEXT / BASELINE">{tr("Baseline Context")}</option>
          </select>
        </div>
      </div>

      {/* SECTION 63: CUSTOM PATTERN LAB */}
      <div className="bg-slate-900 border border-cyan-900/60 rounded-lg p-5 space-y-4 shadow-xl">
        <div className="flex justify-between items-center border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              {tr("Custom Pattern Lab (Section 63)")}
            </h2>
          </div>
          <span className="text-[11px] text-cyan-400 font-bold">
            {tr("Interactive Hypothesis Testing")}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1 text-[11px]">{tr("Condition Dimension:")}</label>
            <select
              value={labCondField}
              onChange={(e) => setLabCondField(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded p-1.5 text-slate-200"
            >
              <option value="formationFamily">Formation Family</option>
              <option value="offensivePersonnel">Offensive Personnel</option>
              <option value="downBucket">Down Bucket</option>
              <option value="distanceBucket">Distance Bucket</option>
              <option value="situationBucket">Situation Bucket</option>
              <option value="motion">Motion</option>
              <option value="fieldZone">Field Zone</option>
              <option value="hash">Hash</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1 text-[11px]">{tr("Condition Value:")}</label>
            <input
              type="text"
              value={labCondValue}
              onChange={(e) => setLabCondValue(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded p-1.5 text-white"
              placeholder="e.g. TRIPS, 11P, 3RD, RED ZONE"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1 text-[11px]">{tr("Outcome Field:")}</label>
            <select
              value={labOutField}
              onChange={(e) => setLabOutField(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded p-1.5 text-slate-200"
            >
              <option value="coverage">Coverage Call</option>
              <option value="front">Defensive Front</option>
              <option value="pressureType">Pressure Type</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1 text-[11px]">{tr("Outcome Value:")}</label>
            <input
              type="text"
              value={labOutValue}
              onChange={(e) => setLabOutValue(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded p-1.5 text-white"
              placeholder="e.g. COVER 3 SKY, OVER, 5-MAN"
            />
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            onClick={handleRunLab}
            disabled={evaluatingLab}
            className="px-4 py-1.5 bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white rounded text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{evaluatingLab ? 'Computing Stats...' : 'Evaluate Hypothesis'}</span>
          </button>
        </div>

        {/* Lab Results Display */}
        {labResult && (
          <div className="p-4 bg-slate-950 rounded border border-cyan-700/60 space-y-3 mt-3 animate-fadeIn">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-cyan-300 text-sm">
                HYPOTHESIS RESULT: {labResult.scoutNote}
              </span>
              <span className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                labResult.actionable === 'YES'
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                  : 'bg-slate-900 text-slate-400 border-slate-800'
              }`}>
                {labResult.strength} (Actionable: {labResult.actionable})
              </span>
            </div>

            <div className="grid grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                <span className="text-slate-500 text-[10px] block">{tr("SAMPLE (COMPARABLE N):")}</span>
                <strong className="text-white text-sm">{labResult.matchingN} / {labResult.comparableN}</strong>
              </div>
              <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                <span className="text-slate-500 text-[10px] block">{tr("CONDITIONAL RATE:")}</span>
                <strong className="text-cyan-300 text-sm">{(labResult.rate * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                <span className="text-slate-500 text-[10px] block">{tr("BASELINE RATE & LIFT:")}</span>
                <strong className="text-emerald-400 text-sm">{labResult.lift}x Lift</strong>{' '}
                <span className="text-[10px] text-slate-400">({(labResult.baselineRate * 100).toFixed(0)}% base)</span>
              </div>
              <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                <span className="text-slate-500 text-[10px] block">{tr("V5 PATTERN SCORE:")}</span>
                <strong className="text-amber-400 text-sm">{labResult.score} / 100</strong>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-[11px] pt-1 border-t border-slate-900 text-slate-300">
              <div>
                <strong className="text-cyan-400 block text-[10px]">{tr("RECOMMENDED ATTACK:")}</strong>
                {labResult.primaryAttack}
              </div>
              <div>
                <strong className="text-emerald-400 block text-[10px]">{tr("EXPECTED DEFENSIVE ANSWER & COUNTER:")}</strong>
                {labResult.counter}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SEARCH & FILTERS */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search tendencies (e.g. 3rd & 7+, Cover 3, Over)..."
            className="w-full bg-slate-900 border border-slate-800 rounded pl-9 pr-3 py-2 text-xs text-white"
          />
        </div>
      </div>

      {/* Tendencies Table / Card Grid */}
      <div className="space-y-3">
        {filteredTendencies.map((tend) => {
          const isStrong = tend.strength === 'STRONG TENDENCY';
          const isCandidate = tend.strength === 'TENDENCY CANDIDATE';

          return (
            <div
              key={tend.tendencyId}
              className={`bg-slate-900 border rounded-lg p-4 space-y-3 transition ${
                isStrong
                  ? 'border-emerald-700/60 shadow-md shadow-emerald-950/20'
                  : isCandidate
                  ? 'border-cyan-800/60'
                  : 'border-slate-800'
              }`}
            >
              {/* Header row */}
              <div className="flex justify-between items-start">
                <div>
                  <div className="text-[10px] text-cyan-400 font-bold uppercase">
                    {tend.primaryDimension}
                  </div>
                  <h3 className="text-sm font-bold text-white mt-0.5">
                    {tend.scoutStatement}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                    isStrong
                      ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                      : isCandidate
                      ? 'bg-cyan-950 text-cyan-300 border-cyan-800'
                      : 'bg-slate-950 text-slate-400 border-slate-800'
                  }`}>
                    {tend.strength}
                  </span>

                  <span className="text-xs font-bold text-amber-400 bg-amber-950/80 px-2 py-0.5 rounded border border-amber-800">
                    Score: {tend.score}/100
                  </span>
                </div>
              </div>

              {/* Statistics Row (Identifiable Denominators!) */}
              <div className="grid grid-cols-4 gap-3 text-xs bg-slate-950 p-2.5 rounded border border-slate-800/80">
                <div>
                  <span className="text-slate-500 text-[10px] block">{tr("IDENTIFIABLE SAMPLE (N):")}</span>
                  <strong className="text-white">{tend.numeratorN} / {tend.denominatorN}</strong>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block">{tr("CONDITIONAL RATE:")}</span>
                  <strong className="text-cyan-300">{(tend.rate * 100).toFixed(1)}%</strong>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block">{tr("BASELINE RATE:")}</span>
                  <strong className="text-slate-300">{(tend.baselineRate * 100).toFixed(1)}%</strong> ({tend.baselineN}/{tend.baselineTotal})
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block">LIFT (CONDITIONAL / BASE):</span>
                  <strong className="text-emerald-400">{tend.lift}x</strong>
                </div>
              </div>

              {/* Football Implication & Counter */}
              {tend.primaryAttack && (
                <div className="grid grid-cols-2 gap-3 text-[11px] text-slate-300 pt-1 border-t border-slate-800/80">
                  <div>
                    <span className="text-slate-500 block text-[10px]">{tr("GAME PLAN ATTACK:")}</span>
                    {tend.primaryAttack}
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">{tr("COUNTER / ADJUSTMENT:")}</span>
                    {tend.counter || 'Monitor adjustment.'}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
