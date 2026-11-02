import React, { useState } from 'react';
import {
  FileSpreadsheet,
  Download,
  FileCode,
  Printer,
  CheckCircle2,
  Table
} from 'lucide-react';
import {useLocale} from '../i18n/LocaleContext';

export const ExportsView: React.FC = () => {
  const [downloading, setDownloading] = useState<string | null>(null);
  const {t,locale}=useLocale();

  const handleDownload = async (url: string, filename: string, id: string) => {
    try {
      setDownloading(id);
      const endpoint = id === 'json' ? url : `${url}?locale=${encodeURIComponent(locale)}`;
      const res = await fetch(endpoint);
      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (err) {
      console.error('Download error:', err);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="flex-1 p-6 bg-slate-950 text-slate-200 overflow-y-auto font-mono space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-4 rounded-lg">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-cyan-400" />{t("Scout Data & Workbook Exports (Section 83-90)")}</h1>
          <p className="text-xs text-slate-400 mt-0.5">{t("Full multi-sheet Excel workbooks, raw JSON database backups, and printable game-plan sheets.")}</p>
        </div>
      </div>

      {/* Export Options Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
        {/* V5 Workbook Export */}
        <div className="bg-slate-900 border border-cyan-800/80 rounded-lg p-5 space-y-4 shadow-xl">
          <div className="flex justify-between items-start">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-cyan-950 rounded-lg border border-cyan-700 text-cyan-400">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">{t("VQC v5 Automated Workbook (.xlsx)")}</h3>
                <span className="text-[11px] text-cyan-400 font-semibold">{t("17 Canonical Sheets (Section 86)")}</span>
              </div>
            </div>

            <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-2 py-0.5 rounded font-bold">{t("Recommended")}</span>
          </div>

          <p className="text-xs text-slate-300">
            {t("Contains all 17 automated sheets: SNAPS_MASTER, RAW_OBSERVATIONS, TACTICAL_ANALYSIS, REVISION_LOG, PLAYERS, AUTO_TENDENCY_ENGINE, CUSTOM_PATTERN_LAB, AUTO_GAME_PLAN, RULE_LIBRARY, ENGINE_CONFIG, and DASHBOARD.")}
          </p>

          <div className="text-[11px] text-slate-400 space-y-1 bg-slate-950 p-2.5 rounded border border-slate-800">
            <div>{t("✓ Verified conditional rate & lift calculations")}</div>
            <div>{t("✓ VPS (Vulnerability Priority Score) matrix")}</div>
            <div>{t("✓ Traceable data lineage for every play call")}</div>
          </div>

          <button
            onClick={() => handleDownload('/api/export/v5', 'VQC_v5_Automated_Tendency_GamePlan_Engine.xlsx', 'v5')}
            disabled={downloading === 'v5'}
            className="w-full py-2.5 bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white rounded text-xs font-bold transition flex items-center justify-center gap-2 shadow"
          >
            <Download className="w-4 h-4" />
            <span>{downloading === 'v5' ? t('Generating Workbook...') : t('Download V5 Workbook (.xlsx)')}</span>
          </button>
        </div>

        {/* V4 Workbook Export */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex justify-between items-start">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-slate-400">
                <Table className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">{t("VQC v4 Universal Scout Schema (.xlsx)")}</h3>
                <span className="text-[11px] text-slate-400 font-semibold">{t("12 Base Sheets (Section 83)")}</span>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-300">
            {t("The standard 12-sheet universal scout schema: VOCAB, README, SNAPS_MASTER, RAW_OBSERVATIONS, TACTICAL_ANALYSIS, REVISION_LOG, PLAYERS, TENDENCIES, VULNERABILITIES, ST_SNAPS, DATA_DICTIONARY, DASHBOARD.")}
          </p>

          <div className="text-[11px] text-slate-400 space-y-1 bg-slate-950 p-2.5 rounded border border-slate-800">
            <div>{t("✓ Standard Excel pivot table ready")}</div>
            <div>{t("✓ Complete vocabulary enum dictionary")}</div>
            <div>{t("✓ Raw observation facts with timestamps")}</div>
          </div>

          <button
            onClick={() => handleDownload('/api/export/v4', 'VQC_v4_Universal_Scout_Schema.xlsx', 'v4')}
            disabled={downloading === 'v4'}
            className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded text-xs font-bold transition flex items-center justify-center gap-2 border border-slate-700"
          >
            <Download className="w-4 h-4" />
            <span>{downloading === 'v4' ? t('Generating Workbook...') : t('Download V4 Workbook (.xlsx)')}</span>
          </button>
        </div>

        {/* JSON Database Backup */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-purple-400">
              <FileCode className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">{t("Full Database JSON Backup")}</h3>
              <span className="text-[11px] text-slate-400">{t("Complete Structured System Backup")}</span>
            </div>
          </div>

          <p className="text-xs text-slate-300">
            {t("Raw JSON snapshot of all collections: snaps, rawObservations, tacticalAnalyses, qcReviews, revisionLog, players, tendencies, vulnerabilities, and ruleLibrary.")}
          </p>

          <button
            onClick={() => handleDownload('/api/export/json', 'VQC_Full_Database_Backup.json', 'json')}
            disabled={downloading === 'json'}
            className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded text-xs font-bold transition flex items-center justify-center gap-2 border border-slate-700"
          >
            <Download className="w-4 h-4" />
            <span>{t("Download JSON Snapshot")}</span>
          </button>
        </div>

        {/* Scout Playcards & Pranchas Táticas (Opção 4) */}
        <div className="bg-slate-900 border border-emerald-800/80 rounded-lg p-5 space-y-4 shadow-xl">
          <div className="flex justify-between items-start">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-emerald-950 rounded-lg border border-emerald-700 text-emerald-400">
                <Printer className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  Scout Playcards & Pranchas Táticas
                </h3>
                <span className="text-[11px] text-emerald-400 font-semibold">
                  PNG em Alta Definição (1600x900) & PDF para Impressão
                </span>
              </div>
            </div>

            <span className="text-[10px] bg-cyan-950 text-cyan-300 border border-cyan-800 px-2 py-0.5 rounded font-bold">
              Opção 4
            </span>
          </div>

          <p className="text-xs text-slate-300">
            Gere pranchas táticas de estudo com o campinho 2D em alta resolução, rotas completas, alinhamentos da defesa adversária, defensores em conflito e notas de execução prontas para impressão ou reunião de vídeo.
          </p>

          <div className="text-[11px] text-slate-400 space-y-1 bg-slate-950 p-2.5 rounded border border-slate-800">
            <div>✓ Disponível com 1 clique direto no Campinho 2D (botão 🖨️ Playcard)</div>
            <div>✓ Exportação PNG ultra-nítida com dossiê lateral e chaves de leitura</div>
            <div>✓ Impressão limpa em PDF formatada para pranchetas de treino</div>
          </div>
        </div>

        {/* Printable Executive Dossier */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-amber-400">
              <Printer className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">{t("Coaching Staff Print Sheet")}</h3>
              <span className="text-[11px] text-slate-400">{t("Laminated Call Sheet Format")}</span>
            </div>
          </div>

          <p className="text-xs text-slate-300">
            {t("Formatted printable view of the Advance Scout identity report and Situational Game Plan call sheets for sideline or press-box use.")}
          </p>

          <button
            onClick={() => window.print()}
            className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded text-xs font-bold transition flex items-center justify-center gap-2 border border-slate-700"
          >
            <Printer className="w-4 h-4" />
            <span>{t("Print Call Sheets")}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
