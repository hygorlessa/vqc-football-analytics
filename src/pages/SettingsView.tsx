import React, { useState, useEffect } from 'react';
import {
  Settings,
  Cpu,
  Sliders,
  BookOpen,
  Save,
  CheckCircle2,
  RefreshCw,
  Plus
} from 'lucide-react';
import { EngineConfig, RuleLibraryEntry } from '../../server/types/football';
import { api } from '../api/client';
import {LanguageSelector,useLocale} from '../i18n/LocaleContext';
import type { ModelMetadataReadiness } from '../../server/ai/modelReadiness';
import type { FlagshipInferenceSmokeResult } from '../../server/ai/flagshipInferenceSmoke';

export const SettingsView: React.FC = () => {
  const {t}=useLocale();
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
    catch(e:any){setSmokeError(e?.body?.error||e?.message||'Teste não realizado. Verifique os logs do servidor.');}
    finally{setSmokeBusy(false);}
  };
  const checkReadiness=async()=>{
    setCheckingModel(true);setModelCheck(null);setModelCheckError('');
    try{setModelCheck(await api.getFlagshipModelReadiness());}
    catch(e:any){setModelCheckError(e?.body?.error||'Consulta de metadados indisponível. Confira o backend.');}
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
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />{t("Loading System Engine Configuration...")}</div>
    );
  }

  const selectedRule = rules.find((r) => r.ruleId === selectedRuleId) || rules[0];

  return (
    <div className="flex-1 p-6 bg-slate-950 text-slate-200 overflow-y-auto font-mono space-y-6">
      <section className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-2" aria-label={t('Language')}>
        <LanguageSelector />
        <p className="text-[11px] text-slate-400">{t('Your language preference is saved on this device.')}</p>
        <p className="text-[11px] text-cyan-300">{t('Technical football terms and canonical fields remain unchanged.')}</p>
      </section>
      {/* Header */}
      <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-4 rounded-lg">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <Settings className="w-5 h-5 text-cyan-400" />{t("VQC Engine Configuration & Rule Library")}</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Model Routing • Statistical Thresholds (Section 53) • Football Tactical Rule Library (Section 65)
          </p>
        </div>

        {savedSuccess && (
          <span className="text-xs text-emerald-400 font-bold flex items-center gap-1.5 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4" /> Changes Saved Successfully
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* LEFT COLUMN: MODEL ROUTING & STATISTICAL THRESHOLDS */}
        <div className="space-y-6">
          {/* Centralized Model Routing (Section 7) */}
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2 text-cyan-400 font-bold text-sm border-b border-slate-800 pb-2">
              <Cpu className="w-4 h-4" />
              <span>Gemini Model Routing (Section 7)</span>
            </div>

            <p className="text-xs text-slate-400">
              VQC 7.1 Accuracy Mode routes all critical visual/tactical agents through the deep model. The fast model remains available for future low-risk/background tagging tasks.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">
                  GEMINI_FAST_MODEL (Low-risk / Background Tasks):
                </label>
                <input
                  type="text"
                  value={config.geminiFastModel}
                  onChange={(e) => setConfig({ ...config, geminiFastModel: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  GEMINI_DEEP_MODEL (Film Tagger, Formation Verifier, Tactical Analyst, QC & Advance Scout):
                </label>
                <input
                  type="text"
                  value={config.geminiDeepModel}
                  onChange={(e) => setConfig({ ...config, geminiDeepModel: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  GEMINI_VIDEO_MODEL (File Vision Pipeline):
                </label>
                <input
                  type="text"
                  value={config.geminiVideoModel}
                  onChange={(e) => setConfig({ ...config, geminiVideoModel: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>
            </div>
            <div className="border-t border-slate-800 pt-3 text-xs space-y-2">
              <h3 className="font-bold text-cyan-300">Diagnóstico de acesso ao modelo (sem gerar conteúdo)</h3>
              <p className="text-slate-400">Consulta SOMENTE metadados do modelo configurado no servidor via Vertex AI. Não executa agentes, não envia frames e não comprova quota ou sucesso de inferência.</p>
              <button type="button" onClick={()=>void checkReadiness()} disabled={checkingModel}
                className="border border-cyan-800 rounded px-3 py-2 text-cyan-300 disabled:opacity-50">
                {checkingModel?'Consultando metadados...':'Verificar metadados do modelo'}
              </button>
              {modelCheck&&<div role="status" className="p-3 rounded border border-slate-700 bg-slate-950 space-y-1">
                <p>Modelo consultado: <strong>{modelCheck.model}</strong></p>
                <p>Estado: <strong>{modelCheck.status}</strong></p>
                <p>{modelCheck.detail}</p>
                <p className="text-amber-300">Inferência validada: NÃO • Tokens gerados: 0</p>
              </div>}
              {modelCheckError&&<p role="alert" className="text-rose-300">{modelCheckError}</p>}
              <div className="border-t border-slate-800 pt-3 space-y-2">
                <h3 className="font-bold text-cyan-300">Teste real de inferência (opcional e pago)</h3>
                <p className="text-amber-300">Executa apenas uma solicitação de TEXTO ao modelo salvo, com saída limitada a 512 tokens. Poderá consumir créditos. Não envia frames e não executa auditorias. O servidor impõe intervalo mínimo de 10 minutos entre tentativas nesta instância.</p>
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={smokeConsent} onChange={e=>setSmokeConsent(e.target.checked)}
                    className="mt-0.5"/>
                  <span>Autorizo uma chamada paga de teste ao Vertex AI usando o modelo configurado.</span>
                </label>
                <button type="button" onClick={()=>void runPaidSmoke()} disabled={!smokeConsent||smokeBusy}
                  className="border rounded px-3 py-2 border-amber-700 text-amber-200 disabled:opacity-40">
                  {smokeBusy?'Executando uma única chamada...':'Executar teste de inferência (consome créditos)'}
                </button>
                {smokeResult&&<div role="status" className="rounded border border-slate-700 bg-slate-950 p-3 space-y-1">
                  <p>Modelo executado: <strong>{smokeResult.model}</strong></p>
                  <p>Estado: <strong>{smokeResult.status}</strong></p>
                  <p>{smokeResult.message}</p>
                  <p>Tokens: entrada {smokeResult.tokens.input??'não informado'} • saída {smokeResult.tokens.output??'não informado'} • raciocínio {smokeResult.tokens.thinking??'não informado'} • total {smokeResult.tokens.total??'não informado'}</p>
                </div>}
                {smokeError&&<p role="alert" className="text-rose-300">{smokeError}</p>}
              </div>
            </div>
          </div>

          {/* Engine Thresholds (Section 53) */}
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm border-b border-slate-800 pb-2">
              <Sliders className="w-4 h-4" />
              <span>Statistical Tendency Thresholds (Section 53)</span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Min Comparable Sample:</label>
                <input
                  type="number"
                  value={config.minComparableSample}
                  onChange={(e) => setConfig({ ...config, minComparableSample: parseInt(e.target.value, 10) || 3 })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Strong Tendency Sample:</label>
                <input
                  type="number"
                  value={config.strongTendencySample}
                  onChange={(e) => setConfig({ ...config, strongTendencySample: parseInt(e.target.value, 10) || 6 })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Candidate Min Rate (0.0-1.0):</label>
                <input
                  type="number"
                  step="0.05"
                  value={config.candidateMinRate}
                  onChange={(e) => setConfig({ ...config, candidateMinRate: parseFloat(e.target.value) || 0.5 })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Strong Min Rate (0.0-1.0):</label>
                <input
                  type="number"
                  step="0.05"
                  value={config.strongMinRate}
                  onChange={(e) => setConfig({ ...config, strongMinRate: parseFloat(e.target.value) || 0.65 })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Candidate Min Lift (x):</label>
                <input
                  type="number"
                  step="0.05"
                  value={config.candidateMinLift}
                  onChange={(e) => setConfig({ ...config, candidateMinLift: parseFloat(e.target.value) || 1.2 })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Strong Min Lift (x):</label>
                <input
                  type="number"
                  step="0.05"
                  value={config.strongMinLift}
                  onChange={(e) => setConfig({ ...config, strongMinLift: parseFloat(e.target.value) || 1.35 })}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={handleSaveConfig}
                className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow"
              >
                <Save className="w-4 h-4" />
                <span>{t("Save Configuration")}</span>
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: RULE LIBRARY EDITOR (Section 65) */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2 text-purple-400 font-bold text-sm">
                <BookOpen className="w-4 h-4" />
                <span>Tactical Rule Library Editor (Section 65)</span>
              </div>
              <span className="text-[10px] text-slate-400">{rules.length} Rules Seeded</span>
            </div>

            {/* Rule Selector */}
            <div>
              <label className="block text-slate-400 mb-1 text-xs">{t("Select Football Concept Rule:")}</label>
              <select
                value={selectedRuleId}
                onChange={(e) => setSelectedRuleId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white text-xs"
              >
                {rules.map((r) => (
                  <option key={r.ruleId} value={r.ruleId}>
                    {r.outcomeValue} ({r.outcomeField})
                  </option>
                ))}
              </select>
            </div>

            {selectedRule && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Defensive Behavior:</label>
                  <textarea
                    value={selectedRule.defensiveBehavior}
                    onChange={(e) => {
                      const updated = { ...selectedRule, defensiveBehavior: e.target.value };
                      setRules(rules.map((r) => (r.ruleId === updated.ruleId ? updated : r)));
                    }}
                    rows={2}
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Conflict Created:</label>
                  <textarea
                    value={selectedRule.likelyConflict}
                    onChange={(e) => {
                      const updated = { ...selectedRule, likelyConflict: e.target.value };
                      setRules(rules.map((r) => (r.ruleId === updated.ruleId ? updated : r)));
                    }}
                    rows={2}
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Induction Method (How to force it):</label>
                  <textarea
                    value={selectedRule.inductionMethod}
                    onChange={(e) => {
                      const updated = { ...selectedRule, inductionMethod: e.target.value };
                      setRules(rules.map((r) => (r.ruleId === updated.ruleId ? updated : r)));
                    }}
                    rows={2}
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Primary Attack:</label>
                  <input
                    type="text"
                    value={selectedRule.primaryAttack}
                    onChange={(e) => {
                      const updated = { ...selectedRule, primaryAttack: e.target.value };
                      setRules(rules.map((r) => (r.ruleId === updated.ruleId ? updated : r)));
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Expected Defensive Answer & Counter:</label>
                  <textarea
                    value={selectedRule.counter}
                    onChange={(e) => {
                      const updated = { ...selectedRule, counter: e.target.value };
                      setRules(rules.map((r) => (r.ruleId === updated.ruleId ? updated : r)));
                    }}
                    rows={2}
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-800 flex justify-end">
            <button
              onClick={() => selectedRule && handleSaveRule(selectedRule)}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow"
            >
              <Save className="w-4 h-4" />
              <span>Save Rule to Library</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
