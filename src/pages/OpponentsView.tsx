import React, { useState, useEffect } from 'react';
import { Users, Plus, RefreshCw } from 'lucide-react';
import { OpponentRecord } from '../../server/types/football';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

const fieldClass =
  'min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60';

export const OpponentsView: React.FC = () => {
  const { t: tr } = useLocale();
  const [opponents, setOpponents] = useState<OpponentRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // New Opponent Modal
  const [showModal, setShowModal] = useState<boolean>(false);
  const [name, setName] = useState<string>('');
  const [abbr, setAbbr] = useState<string>('');
  const [conference, setConference] = useState<string>('');
  const [season, setSeason] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  useEffect(() => {
    loadOpponents();
  }, []);

  const loadOpponents = async () => {
    try {
      setLoading(true);
      const data = await api.getOpponents();
      setOpponents(data);
    } catch (err) {
      console.error('Failed to load opponents:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!name.trim()) return;
    try {
      await api.createOpponent({
        name,
        abbreviation: abbr || name.substring(0, 3).toUpperCase(),
        conference,
        season,
        notes,
        gamesCount: 0,
        totalSnaps: 0
      });
      setShowModal(false);
      setName('');
      setAbbr('');
      setConference('');
      setSeason('');
      setNotes('');
      await loadOpponents();
    } catch (err) {
      console.error('Failed to create opponent:', err);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-950 text-sm text-slate-400">
        <RefreshCw className="mr-2 h-5 w-5 animate-spin text-cyan-300" />
        {tr('Loading Opponents Library...')}
      </div>
    );
  }

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={tr('Opponents')}
          subtitle={tr('Opponent rosters, conference schemes, and historical tendency repositories.')}
          actions={
            <Button variant="primary" onClick={() => setShowModal(true)} icon={<Plus className="h-4 w-4" />}>
              {tr('Add Opponent')}
            </Button>
          }
        />

        {opponents.length === 0 ? (
          <Card>
            <EmptyState mascot="idle"
              icon={<Users className="h-10 w-10" />}
              title={tr('No opponents yet')}
              hint={tr('Add the teams you will face so films and scouting can be grouped by opponent.')}
              action={<Button variant="primary" onClick={() => setShowModal(true)} icon={<Plus className="h-4 w-4" />}>{tr('Add Opponent')}</Button>}
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {opponents.map((opp) => (
              <Card key={opp.opponentId}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-slate-950/60 text-sm font-semibold text-cyan-200">
                      {opp.abbreviation}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-semibold text-white">{opp.name}</h3>
                      <div className="mt-0.5 text-sm text-slate-400">
                        {[opp.conference, opp.season ? fill(tr('Season {s}'), { s: opp.season }) : ''].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </div>
                  <Badge tone="accent">{fill(tr('{g} games · {n} snaps'), { g: opp.gamesCount, n: opp.totalSnaps })}</Badge>
                </div>
                <p className="mt-3 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300">
                  {opp.notes || tr('No preliminary scouting notes recorded.')}
                </p>
              </Card>
            ))}
          </div>
        )}

        {/* CREATE MODAL */}
        {showModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" aria-label={tr('Add New Opponent')} className="max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-slate-900 p-5 shadow-2xl sm:p-6">
              <h3 className="border-b border-white/10 pb-3 text-lg font-semibold text-white">{tr('Add New Opponent')}</h3>

              <div className="space-y-4">
                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Opponent Name:')}</span>
                  <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Clemson" className={fieldClass} />
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Abbreviation:')}</span>
                    <input type="text" value={abbr} onChange={(e) => setAbbr(e.target.value)} placeholder="CLEM" className={fieldClass} />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Conference:')}</span>
                    <input type="text" value={conference} onChange={(e) => setConference(e.target.value)} placeholder={tr('Optional')} className={fieldClass} />
                  </label>
                </div>

                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Season:')}</span>
                  <input type="text" value={season} onChange={(e) => setSeason(e.target.value)} placeholder={tr('Optional')} className={fieldClass} />
                </label>

                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Scout Notes:')}</span>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={tr('4-2-5 base defense with heavy man-free pressure on 3rd down...')}
                    rows={3}
                    className={fieldClass}
                  />
                </label>
              </div>

              <div className="flex justify-end gap-3 border-t border-white/10 pt-4">
                <Button variant="secondary" onClick={() => setShowModal(false)}>{tr('Cancel')}</Button>
                <Button variant="primary" onClick={handleCreate} disabled={!name.trim()}>{tr('Create Opponent')}</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
