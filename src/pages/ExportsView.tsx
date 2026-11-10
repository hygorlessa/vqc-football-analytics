import React, { useState } from 'react';
import { FileSpreadsheet, Download, FileCode, Printer, Table, CheckCircle2 } from 'lucide-react';
import { useLocale } from '../i18n/LocaleContext';
import { Badge, Button, Card, PageHeader } from '../components/ui';

const Checks: React.FC<{ items: string[] }> = ({ items }) => (
  <ul className="space-y-1 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300">
    {items.map((item) => (
      <li key={item} className="flex items-start gap-2">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
        <span>{item.replace(/^✓\s*/, '')}</span>
      </li>
    ))}
  </ul>
);

const Title: React.FC<{ icon: React.ReactNode; title: string; subtitle: string; badge?: React.ReactNode }> = ({ icon, title, subtitle, badge }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-slate-950/60 text-cyan-300">{icon}</div>
      <div className="min-w-0">
        <h3 className="text-base font-semibold text-white">{title}</h3>
        <span className="text-sm text-slate-400">{subtitle}</span>
      </div>
    </div>
    {badge}
  </div>
);

export const ExportsView: React.FC = () => {
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const { t, locale } = useLocale();

  const handleDownload = async (url: string, filename: string, id: string) => {
    try {
      setDownloading(id);
      setError('');
      const endpoint = id === 'json' ? url : `${url}?locale=${encodeURIComponent(locale)}`;
      const res = await fetch(endpoint);
      // Never save an error page as if it were the export.
      if (!res.ok) throw new Error(String(res.status));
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
      setError(t('The download failed. Nothing was saved. Try again in a moment.'));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={t('Exports')}
          subtitle={t('Full multi-sheet Excel workbooks, raw JSON database backups, and printable game-plan sheets.')}
        />

        {error && (
          <div role="alert" className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-100 ring-1 ring-inset ring-rose-400/25">{error}</div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
          {/* V5 Workbook Export */}
          <Card>
            <div className="space-y-4">
              <Title
                icon={<FileSpreadsheet className="h-6 w-6" />}
                title={t('VQC v5 Automated Workbook (.xlsx)')}
                subtitle={t('17 Canonical Sheets (Section 86)')}
                badge={<Badge tone="success">{t('Recommended')}</Badge>}
              />
              <p className="text-sm text-slate-300">
                {t('Contains all 17 automated sheets: SNAPS_MASTER, RAW_OBSERVATIONS, TACTICAL_ANALYSIS, REVISION_LOG, PLAYERS, AUTO_TENDENCY_ENGINE, CUSTOM_PATTERN_LAB, AUTO_GAME_PLAN, RULE_LIBRARY, ENGINE_CONFIG, and DASHBOARD.')}
              </p>
              <Checks items={[t('✓ Verified conditional rate & lift calculations'), t('✓ VPS (Vulnerability Priority Score) matrix'), t('✓ Traceable data lineage for every play call')]} />
              <Button
                variant="primary"
                className="w-full"
                onClick={() => handleDownload('/api/export/v5', 'VQC_v5_Automated_Tendency_GamePlan_Engine.xlsx', 'v5')}
                disabled={downloading === 'v5'}
                icon={<Download className="h-4 w-4" />}
              >
                {downloading === 'v5' ? t('Generating Workbook...') : t('Download V5 Workbook (.xlsx)')}
              </Button>
            </div>
          </Card>

          {/* V4 Workbook Export */}
          <Card>
            <div className="space-y-4">
              <Title icon={<Table className="h-6 w-6" />} title={t('VQC v4 Universal Scout Schema (.xlsx)')} subtitle={t('12 Base Sheets (Section 83)')} />
              <p className="text-sm text-slate-300">
                {t('The standard 12-sheet universal scout schema: VOCAB, README, SNAPS_MASTER, RAW_OBSERVATIONS, TACTICAL_ANALYSIS, REVISION_LOG, PLAYERS, TENDENCIES, VULNERABILITIES, ST_SNAPS, DATA_DICTIONARY, DASHBOARD.')}
              </p>
              <Checks items={[t('✓ Standard Excel pivot table ready'), t('✓ Complete vocabulary enum dictionary'), t('✓ Raw observation facts with timestamps')]} />
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => handleDownload('/api/export/v4', 'VQC_v4_Universal_Scout_Schema.xlsx', 'v4')}
                disabled={downloading === 'v4'}
                icon={<Download className="h-4 w-4" />}
              >
                {downloading === 'v4' ? t('Generating Workbook...') : t('Download V4 Workbook (.xlsx)')}
              </Button>
            </div>
          </Card>

          {/* JSON Database Backup */}
          <Card>
            <div className="space-y-4">
              <Title icon={<FileCode className="h-6 w-6" />} title={t('Full Database JSON Backup')} subtitle={t('Complete Structured System Backup')} />
              <p className="text-sm text-slate-300">
                {t('Raw JSON snapshot of all collections: snaps, rawObservations, tacticalAnalyses, qcReviews, revisionLog, players, tendencies, vulnerabilities, and ruleLibrary.')}
              </p>
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => handleDownload('/api/export/json', 'VQC_Full_Database_Backup.json', 'json')}
                disabled={downloading === 'json'}
                icon={<Download className="h-4 w-4" />}
              >
                {t('Download JSON Snapshot')}
              </Button>
            </div>
          </Card>

          {/* Print sheet */}
          <Card>
            <div className="space-y-4">
              <Title icon={<Printer className="h-6 w-6" />} title={t('Coaching Staff Print Sheet')} subtitle={t('Laminated Call Sheet Format')} />
              <p className="text-sm text-slate-300">
                {t('Formatted printable view of the Advance Scout identity report and Situational Game Plan call sheets for sideline or press-box use.')}
              </p>
              <Button variant="secondary" className="w-full" onClick={() => window.print()} icon={<Printer className="h-4 w-4" />}>
                {t('Print Call Sheets')}
              </Button>
            </div>
          </Card>

          {/* Scout Playcards */}
          <Card>
            <div className="space-y-4">
              <Title
                icon={<Printer className="h-6 w-6" />}
                title={t('Scout playcards and tactical boards')}
                subtitle={t('High-definition PNG (1600x900) and printable PDF')}
                badge={<Badge tone="info">{t('Made in the 2D field')}</Badge>}
              />
              <p className="text-sm text-slate-300">
                {t('Study boards with the 2D field in high resolution, full routes, the opposing defense alignment, defenders in conflict and execution notes, ready to print or show in a film meeting.')}
              </p>
              <Checks items={[t('✓ One click from the 2D field (Playcard button)'), t('✓ Sharp PNG export with a side dossier and reading keys'), t('✓ Clean PDF print formatted for practice clipboards')]} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
