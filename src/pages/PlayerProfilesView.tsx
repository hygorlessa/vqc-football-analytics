import React, { useState, useEffect } from 'react';
import { Users, RefreshCw, AlertCircle } from 'lucide-react';
import { PlayerProfile } from '../../server/types/football';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { Badge, Card, EmptyState, InfoTip, PageHeader } from '../components/ui';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

const selectClass = 'min-h-11 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white focus:border-cyan-400/60';

export const PlayerProfilesView: React.FC = () => {
  const { t: tr } = useLocale();
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedTeam, setSelectedTeam] = useState<string>('ALL');

  useEffect(() => {
    loadPlayers();
  }, []);

  const loadPlayers = async () => {
    try {
      setLoading(true);
      const data = await api.getPlayers();
      setPlayers(data);
    } catch (err) {
      console.error('Failed to load players:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredPlayers = players.filter((p) => {
    if (selectedTeam !== 'ALL' && p.team !== selectedTeam) return false;
    return true;
  });

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-950 text-sm text-slate-400">
        <RefreshCw className="mr-2 h-5 w-5 animate-spin text-cyan-300" />
        {tr('Loading Player Tendency Engine...')}
      </div>
    );
  }

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={tr('Player profiles')}
          subtitle={tr('What each player does on film. A player is only listed when the jersey number was verified; identity is never guessed.')}
          actions={
            <select
              aria-label={tr('Filter by team')}
              value={selectedTeam}
              onChange={(e) => setSelectedTeam(e.target.value)}
              className={selectClass}
            >
              <option value="ALL">{tr('All Teams')}</option>
              {[...new Set(players.map((p) => p.team).filter(Boolean))].sort().map((team) => (
                <option key={team} value={team}>{team}</option>
              ))}
            </select>
          }
        />

        {filteredPlayers.length === 0 ? (
          <Card>
            <EmptyState mascot="idle"
              icon={<Users className="h-10 w-10" />}
              title={tr('No player profiles yet')}
              hint={tr('Profiles appear after plays are audited with a verified jersey number.')}
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredPlayers.map((player) => (
              <Card key={player.playerKey}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-8 min-w-8 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-1 text-sm font-semibold text-cyan-100">
                        #{player.jerseyNo}
                      </span>
                      <h3 className="text-base font-semibold text-white">
                        {player.playerName || fill(tr('Player #{n}'), { n: player.jerseyNo })}
                      </h3>
                      <Badge tone="neutral">{player.team}</Badge>
                    </div>
                    <div className="mt-1.5 text-sm text-slate-400">
                      {player.role} · {tr('Position:')} <strong className="text-slate-200">{player.positionGroup}</strong> · {tr('Side:')} {player.side}
                    </div>
                  </div>
                  <ConfidenceBadge level={player.tendencyConfidence} size="sm" />
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="text-xs text-slate-400">{tr('Identifiable snaps')}</dt>
                    <dd className="mt-1 text-base font-semibold text-white">{player.identifiableSnaps}</dd>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="flex items-center gap-1 text-xs text-slate-400">{tr('Press / off')}<InfoTip text={tr('Snaps lined up pressing the receiver versus off the line.')} /></dt>
                    <dd className="mt-1 text-base font-semibold text-white">{player.pressSnaps} / {player.offSnaps}</dd>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="flex items-center gap-1 text-xs text-slate-400">{tr('Leverage (in / out)')}<InfoTip text={tr('Snaps playing inside versus outside leverage on the receiver.')} /></dt>
                    <dd className="mt-1 text-base font-semibold text-white">{player.insideLeverage} / {player.outsideLeverage}</dd>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="flex items-center gap-1 text-xs text-slate-400">{tr('Early hip turns')}<InfoTip text={tr('Times the hips opened early, out of the vertical releases seen.')} /></dt>
                    <dd className="mt-1 text-base font-semibold text-amber-300">{player.earlyHipOpenings} / {player.verticalReleases}</dd>
                  </div>
                </dl>

                <div className="mt-4 space-y-3 text-sm">
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <span className="block text-xs font-medium text-cyan-300">{tr('OBSERVED PLAYER TENDENCY:')}</span>
                    <p className="mt-0.5 text-slate-100">{player.primaryTendency}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-3">
                    <span className="block text-xs font-medium text-emerald-300">{tr('TACTICAL EXPLOIT NOTE:')}</span>
                    <p className="mt-0.5 text-slate-100">{player.exploitNote}</p>
                  </div>
                  {player.doNotAssume && (
                    <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-amber-100 ring-1 ring-inset ring-amber-400/25">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <strong>{tr('DO NOT ASSUME:')}</strong> {player.doNotAssume}
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
