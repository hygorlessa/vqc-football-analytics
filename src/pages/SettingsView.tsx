import React, { useState, useEffect } from 'react';
import { Cpu, Sliders, BookOpen, Save, CheckCircle2, RefreshCw, Languages } from 'lucide-react';
import { EngineConfig, RuleLibraryEntry } from '../../server/types/football';
import { api } from '../api/client';
import { LanguageSelector, useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { Badge, Button, Card, CardHeader, InfoTip, PageHeader } from '../components/ui';
import type { ModelMetadataReadiness } from '../../server/ai/modelReadiness';
import type { FlagshipInferenceSmokeResult } from '../../server/ai/flagshipInferenceSmoke';

const fieldClass =
  'min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60';

const Field: React.FC<{ label: string; tip?: string; children: React.ReactNode }> = ({ label, tip, children }) => (
  <label className="block text-sm">
    <span className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-400">
      {label}
      {tip && <InfoTip text={tip} />}
    </span>
    {children}
  </label>
);

export const SettingsView: React.FC = () => {
  const { t } = useLocale();
  const [config, setConfig] = useState<EngineConfig | null>(null);
  const [rules, setRules] = useState<RuleLibraryEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);
  const [selectedRuleId, setSelectedRuleId] = useState<string>('');
  const [modelCheck,setModelCheck]=useState<ModelMetadataReadiness|null>(null);
  const [checkingModel,setCheckingModel]=useState(false);
  const [modelCheckError,setModelCheckError]=useState('');
  const [smokeConsent,setSmokeConsent]=useState(false);
  const [smokeBusy,setSmokeBusy]=useState(false);
  const [smokeResult,setSmokeResult]=useState<FlagshipInferenceSmokeResult|null>(null);
  const [smokeError,setSmokeError]=useState('');
  const runPaidSmoke=async()=>{
    if(!smokeConsent||!config||smokeBusy)return;
    setSmokeBusy(true);setSmokeResult(null);setSmokeError('');setSmokeConsent(false);
    try{setSmokeResult(await api.runFlagshipSmokeTest(config.geminiDeepModel));}
    catch(e:any){setSmokeError(e?.body?.error||e?.message||t('Teste não realizado. Verifique os logs do servidor.'));}
    finally{setSmokeBusy(false);}
  };
  const checkReadiness=async()=>{
    setCheckingModel(true);setModelCheck(null);setModelCheckError('');
    try{setModelCheck(await api.getFlagshipModelReadiness());}
    catch(e:any){setModelCheckError(e?.body?.error||t('Consulta de metadados indisponível. Confira o backend.'));}
    finally{setCheckingModel(false);}
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const [cfg, r] = await Promise.all([api.getEngineConfig(), api.getRuleLibrary()]);
      setConfig(cfg);
      setRules(r);
      setModelCheck(null);
      setSmokeResult(null);setSmokeConsent(false);
      if (r.length > 0) setSelectedRuleId(r[0].ruleId);
    } catch (err) {
      console.error('Failed to load settings:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!config) return;
    try {
      await api.updateEngineConfig(config);
      setModelCheck(null);setSmokeResult(null);setSmokeConsent(false);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save config:', err);
    }
  };

  const handleSaveRule = async (rule: RuleLibraryEntry) => {
    try {
      await api.updateRule(rule.ruleId, rule);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to update rule:', err);
    }
  };

  if (loading || !config) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-950 text-sm text-slate-400">
        <RefreshCw className="mr-2 h-5 w-5 animate-spin text-cyan-300" />{t('Loading System Engine Configuration...')}</div>
    );
  }

  const selectedRule = rules.find((r) => r.ruleId === selectedRuleId) || rules[0];
  const updateRule = (patch: Partial<RuleLibraryEntry>) => {
    if (!selectedRule) return;
    const updated = { ...selectedRule, ...patch };
    setRules(rules.map((r) => (r.ruleId === updated.ruleId ? updated : r)));
  };
  const num = (value: string, parse: (v: string) => number, fallback: number) => parse(value) || fallback;

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={t('Settings')}
          subtitle={t('Language, the AI models behind the analysis, the thresholds for tendencies and the tactical rule library')}
          actions={savedSuccess ? (
            <span role="status" className="flex items-center gap-1.5 text-sm font-medium text-emerald-300">
              <CheckCircle2 className="h-4 w-4" /> {t('Changes saved')}
            </span>
          ) : undefined}
        />

        <Card>
          <section aria-label={t('Language')} className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium text-white"><Languages className="h-4 w-4 text-cyan-300" />{t('Language')}</div>
            <LanguageSelector />
            <p className="text-xs text-slate-400">{t('Your language preference is saved on this device.')}</p>
            <p className="text-xs text-cyan-300">{t('Technical football terms and canonical fields remain unchanged.')}</p>
          </section>
        </Card>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {/* LEFT COLUMN: MODEL ROUTING & STATISTICAL THRESHOLDS */}
          <div className="space-y-6">
            <Card>
              <CardHeader
                icon={<Cpu className="h-5 w-5" />}
                title={t('AI models')}
                subtitle={t('Accuracy mode sends every critical visual and tactical agent through the deep model. The fast model stays available for low-risk background tasks.')}
              />
              <div className="space-y-4">
                <Field label={t('Fast model (low-risk and background tasks)')}>
                  <input type="text" value={config.geminiFastModel} onChange={(e) => setConfig({ ...config, geminiFastModel: e.target.value })} className={fieldClass} />
                </Field>
                <Field label={t('Deep model (Film Tagger, Formation Verifier, Tactical Analyst, QC and Advance Scout)')}>
                  <input type="text" value={config.geminiDeepModel} onChange={(e) => setConfig({ ...config, geminiDeepModel: e.target.value })} className={fieldClass} />
                </Field>
                <Field label={t('Video model (file vision pipeline)')}>
                  <input type="text" value={config.geminiVideoModel} onChange={(e) => setConfig({ ...config, geminiVideoModel: e.target.value })} className={fieldClass} />
                </Field>
              </div>

              <div className="mt-5 space-y-3 border-t border-white/10 pt-4 text-sm">
                <h3 className="font-semibold text-white">{t('Diagnóstico de acesso ao modelo (sem gerar conteúdo)')}</h3>
                <p className="text-slate-400">{t('Consulta SOMENTE metadados do modelo configurado no servidor via Vertex AI. Não executa agentes, não envia frames e não comprova quota ou sucesso de inferência.')}</p>
                <Button variant="secondary" onClick={()=>void checkReadiness()} disabled={checkingModel}>
                  {checkingModel?t('Consultando metadados...'):t('Verificar metadados do modelo')}
                </Button>
                {modelCheck&&<div role="status" className="space-y-1 rounded-xl border border-white/10 bg-slate-950/50 p-3">
                  <p>{t('Modelo consultado:')} <strong>{modelCheck.model}</strong></p>
                  <p>{t('Estado:')} <strong>{modelCheck.status}</strong></p>
                  <p>{modelCheck.detail}</p>
                  <p className="text-amber-300">{t('Inferência validada: NÃO • Tokens gerados: 0')}</p>
                </div>}
                {modelCheckError&&<p role="alert" className="text-rose-300">{modelCheckError}</p>}

                <div className="space-y-3 rounded-xl border border-amber-400/25 bg-amber-500/5 p-4">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-white">{t('Teste real de inferência (opcional e pago)')}</h3>
                    <Badge tone="warning">{t('Costs credits')}</Badge>
                  </div>
                  <p className="text-amber-200">{t('Executa apenas uma solicitação de TEXTO ao modelo salvo, com saída limitada a 512 tokens. Poderá consumir créditos. Não envia frames e não executa auditorias. O servidor impõe intervalo mínimo de 10 minutos entre tentativas nesta instância.')}</p>
                  <label className="flex min-h-11 items-start gap-2">
                    <input type="checkbox" checked={smokeConsent} onChange={e=>setSmokeConsent(e.target.checked)}
                      className="mt-1 h-4 w-4"/>
                    <span>{t('Autorizo uma chamada paga de teste ao Vertex AI usando o modelo configurado.')}</span>
                  </label>
                  <Button variant="secondary" onClick={()=>void runPaidSmoke()} disabled={!smokeConsent||smokeBusy}>
                    {smokeBusy?t('Executando uma única chamada...'):t('Executar teste de inferência (consome créditos)')}
                  </Button>
                  {smokeResult&&<div role="status" className="space-y-1 rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <p>{t('Modelo executado:')} <strong>{smokeResult.model}</strong></p>
                    <p>{t('Estado:')} <strong>{smokeResult.status}</strong></p>
                    <p>{smokeResult.message}</p>
                    <p>{fill(t('Tokens: entrada {input} • saída {output} • raciocínio {thinking} • total {total}'),{
                      input:smokeResult.tokens.input??t('não informado'),
                      output:smokeResult.tokens.output??t('não informado'),
                      thinking:smokeResult.tokens.thinking??t('não informado'),
                      total:smokeResult.tokens.total??t('não informado')})}</p>
                  </div>}
                  {smokeError&&<p role="alert" className="text-rose-300">{smokeError}</p>}
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader
                icon={<Sliders className="h-5 w-5" />}
                title={t('When a pattern counts as a tendency')}
                subtitle={t('Minimum sample, rate and lift for the engine to call something a candidate or a strong tendency.')}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t('Minimum comparable sample')} tip={t('Fewest comparable plays before a pattern is shown at all.')}>
                  <input type="number" value={config.minComparableSample}
                    onChange={(e) => setConfig({ ...config, minComparableSample: num(e.target.value, (v) => parseInt(v, 10), 3) })} className={fieldClass} />
                </Field>
                <Field label={t('Strong tendency sample')} tip={t('Plays needed before a pattern can be called a strong tendency.')}>
                  <input type="number" value={config.strongTendencySample}
                    onChange={(e) => setConfig({ ...config, strongTendencySample: num(e.target.value, (v) => parseInt(v, 10), 6) })} className={fieldClass} />
                </Field>
                <Field label={t('Candidate minimum rate (0.0-1.0)')} tip={t('Share of plays where the opponent does it, at least, to be a candidate.')}>
                  <input type="number" step="0.05" value={config.candidateMinRate}
                    onChange={(e) => setConfig({ ...config, candidateMinRate: num(e.target.value, parseFloat, 0.5) })} className={fieldClass} />
                </Field>
                <Field label={t('Strong minimum rate (0.0-1.0)')} tip={t('Same, but to be called a strong tendency.')}>
                  <input type="number" step="0.05" value={config.strongMinRate}
                    onChange={(e) => setConfig({ ...config, strongMinRate: num(e.target.value, parseFloat, 0.65) })} className={fieldClass} />
                </Field>
                <Field label={t('Candidate minimum lift (x)')} tip={t('How many times more often than normal, at least, to be a candidate.')}>
                  <input type="number" step="0.05" value={config.candidateMinLift}
                    onChange={(e) => setConfig({ ...config, candidateMinLift: num(e.target.value, parseFloat, 1.2) })} className={fieldClass} />
                </Field>
                <Field label={t('Strong minimum lift (x)')} tip={t('Same, but to be called a strong tendency.')}>
                  <input type="number" step="0.05" value={config.strongMinLift}
                    onChange={(e) => setConfig({ ...config, strongMinLift: num(e.target.value, parseFloat, 1.35) })} className={fieldClass} />
                </Field>
              </div>
              <div className="mt-4 flex justify-end">
                <Button variant="primary" onClick={handleSaveConfig} icon={<Save className="h-4 w-4" />}>{t('Save Configuration')}</Button>
              </div>
            </Card>
          </div>

          {/* RIGHT COLUMN: RULE LIBRARY EDITOR */}
          <Card>
            <CardHeader
              icon={<BookOpen className="h-5 w-5" />}
              title={t('Tactical rule library')}
              subtitle={t('The football rules the engine uses when the opponent film is not enough yet. Edit with care.')}
              action={<Badge tone="neutral">{fill(t('{n} rules'), { n: rules.length })}</Badge>}
            />
            <div className="space-y-4">
              <Field label={t('Select Football Concept Rule:')}>
                <select value={selectedRuleId} onChange={(e) => setSelectedRuleId(e.target.value)} className={fieldClass}>
                  {rules.map((r) => (
                    <option key={r.ruleId} value={r.ruleId}>
                      {r.outcomeValue} ({r.outcomeField})
                    </option>
                  ))}
                </select>
              </Field>

              {selectedRule && (
                <div className="space-y-4">
                  <Field label={t('Defensive behavior')}>
                    <textarea value={selectedRule.defensiveBehavior} onChange={(e) => updateRule({ defensiveBehavior: e.target.value })} rows={2} className={fieldClass} />
                  </Field>
                  <Field label={t('Conflict created')}>
                    <textarea value={selectedRule.likelyConflict} onChange={(e) => updateRule({ likelyConflict: e.target.value })} rows={2} className={fieldClass} />
                  </Field>
                  <Field label={t('Induction method (how to force it)')}>
                    <textarea value={selectedRule.inductionMethod} onChange={(e) => updateRule({ inductionMethod: e.target.value })} rows={2} className={fieldClass} />
                  </Field>
                  <Field label={t('Primary attack')}>
                    <input type="text" value={selectedRule.primaryAttack} onChange={(e) => updateRule({ primaryAttack: e.target.value })} className={fieldClass} />
                  </Field>
                  <Field label={t('Expected defensive answer and counter')}>
                    <textarea value={selectedRule.counter} onChange={(e) => updateRule({ counter: e.target.value })} rows={2} className={fieldClass} />
                  </Field>
                </div>
              )}
            </div>
            <div className="mt-4 flex justify-end border-t border-white/10 pt-4">
              <Button variant="primary" onClick={() => selectedRule && handleSaveRule(selectedRule)} icon={<Save className="h-4 w-4" />}>
                {t('Save rule to library')}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
