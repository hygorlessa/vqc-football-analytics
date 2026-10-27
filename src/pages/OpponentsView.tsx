import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Shield,
  Film,
  Calendar,
  RefreshCw
} from 'lucide-react';
import { OpponentRecord } from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';

export const OpponentsView: React.FC = () => {
  const {t: tr}=useLocale();
  const [opponents, setOpponents] = useState<OpponentRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // New Opponent Modal
  const [showModal, setShowModal] = useState<boolean>(false);
  const [name, setName] = useState<string>('');
  const [abbr, setAbbr] = useState<string>('');
  const [conference, setConference] = useState<string>('SEC');
  const [season, setSeason] = useState<string>('2026');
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
      setNotes('');
      await loadOpponents();
    } catch (err) {
      console.error('Failed to create opponent:', err);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />
        {tr("Loading Opponents Library...")}
      </div>
    );
  }

  return (
    <div className="flex-1 p-6 bg-slate-950 text-slate-200 overflow-y-auto font-mono space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-4 rounded-lg">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <Users className="w-5 h-5 text-cyan-400" />
            {tr("Opponent Intelligence Library (Section 74)")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {tr("Opponent rosters, conference schemes, and historical tendency repositories.")}
          </p>
        </div>

        <button
          onClick={() => setShowModal(true)}
          className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow"
        >
          <Plus className="w-4 h-4" />
          <span>{tr("Add Opponent")}</span>
        </button>
      </div>

      {/* Opponents Grid */}
      <div className="grid grid-cols-2 gap-4">
        {opponents.map((opp) => (
          <div
            key={opp.opponentId}
            className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-3 hover:border-slate-700 transition"
          >
            <div className="flex justify-between items-start">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded bg-gradient-to-br from-slate-800 to-slate-950 border border-slate-700 flex items-center justify-center font-bold text-cyan-400 text-sm shadow">
                  {opp.abbreviation}
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">{opp.name}</h3>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {opp.conference} • Season {opp.season}
                  </div>
                </div>
              </div>

              <span className="text-xs text-cyan-300 bg-cyan-950 px-2 py-0.5 rounded border border-cyan-800">
                {opp.gamesCount} Games • {opp.totalSnaps} Snaps
              </span>
            </div>

            <p className="text-xs text-slate-300 bg-slate-950 p-2.5 rounded border border-slate-800">
              {opp.notes || 'No preliminary scouting notes recorded.'}
            </p>
          </div>
        ))}
      </div>

      {/* CREATE MODAL */}
      {showModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-lg max-w-md w-full p-5 space-y-4 font-mono text-xs shadow-2xl">
            <h3 className="font-bold text-white text-sm border-b border-slate-800 pb-2">
              {tr("Add New Opponent")}
            </h3>

            <div className="space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">{tr("Opponent Name:")}</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Clemson"
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{tr("Abbreviation:")}</label>
                  <input
                    type="text"
                    value={abbr}
                    onChange={(e) => setAbbr(e.target.value)}
                    placeholder="e.g. CLEM"
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{tr("Conference:")}</label>
                  <input
                    type="text"
                    value={conference}
                    onChange={(e) => setConference(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">{tr("Season:")}</label>
                <input
                  type="text"
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">{tr("Scout Notes:")}</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. 4-2-5 base defense with heavy man-free pressure on 3rd down..."
                  rows={3}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                onClick={() => setShowModal(false)}
                className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded"
              >
                {tr("Cancel")}
              </button>
              <button
                onClick={handleCreate}
                disabled={!name.trim()}
                className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded font-bold"
              >
                {tr("Create Opponent")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
