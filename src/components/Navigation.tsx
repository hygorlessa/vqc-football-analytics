import React from 'react';
import {
  Film,
  ShieldCheck,
  Compass,
  TrendingUp,
  Target,
  Users,
  Flag,
  FileSpreadsheet,
  Settings,
  LayoutDashboard,
  RotateCcw,
  Sparkles,
  LogOut,
  UserCheck,
  ScanSearch,
  BarChart3,
  Wallet
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';

export type AppTab =
  | 'dashboard'
  | 'games'
  | 'qc'
  | 'advance-scout'
  | 'tactical-intelligence'
  | 'benchmark-center'
  | 'cost-intelligence'
  | 'tendencies'
  | 'vulnerabilities'
  | 'players'
  | 'special-teams'
  | 'game-plan'
  | 'opponents'
  | 'exports'
  | 'settings';

interface Props {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  pendingQCCount?: number;
  onResetDemoData: () => void;
}

export const Navigation: React.FC<Props> = ({
  activeTab,
  onSelectTab,
  pendingQCCount = 0,
  onResetDemoData
}) => {
  const { user, signOut } = useAuth();

  const navItems: { tab: AppTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { tab: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { tab: 'games', label: 'Games & Film', icon: <Film className="w-4 h-4" /> },
    {
      tab: 'qc',
      label: 'QC Queue',
      icon: <ShieldCheck className="w-4 h-4" />,
      badge: pendingQCCount > 0 ? pendingQCCount : undefined
    },
    { tab: 'advance-scout', label: 'Advance Scout', icon: <Compass className="w-4 h-4" /> },
    { tab: 'tactical-intelligence', label: 'Tactical Intelligence', icon: <ScanSearch className="w-4 h-4" /> },
    { tab: 'benchmark-center', label: 'Benchmark Center', icon: <BarChart3 className="w-4 h-4" /> },
    { tab: 'cost-intelligence', label: 'Cost & Token Intelligence', icon: <Wallet className="w-4 h-4" /> },
    { tab: 'tendencies', label: 'Tendency Engine', icon: <TrendingUp className="w-4 h-4" /> },
    { tab: 'vulnerabilities', label: 'Vulnerabilities', icon: <Target className="w-4 h-4" /> },
    { tab: 'game-plan', label: 'Game Plan Board', icon: <Sparkles className="w-4 h-4 text-emerald-400" /> },
    { tab: 'players', label: 'Player Profiles', icon: <Users className="w-4 h-4" /> },
    { tab: 'special-teams', label: 'Special Teams', icon: <Flag className="w-4 h-4" /> },
    { tab: 'opponents', label: 'Opponents', icon: <Users className="w-4 h-4" /> },
    { tab: 'exports', label: 'Exports (V4 / V5)', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { tab: 'settings', label: 'Config & Rules', icon: <Settings className="w-4 h-4" /> }
  ];

  return (
    <aside className="w-64 bg-[#0B132B] border-r border-slate-800 flex flex-col justify-between shrink-0 select-none">
      {/* Brand Header */}
      <div>
        <div className="p-4 border-b border-slate-800/80 bg-slate-950/40">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-gradient-to-br from-cyan-500 to-emerald-600 flex items-center justify-center shadow-lg shadow-cyan-900/30">
              <span className="font-mono font-black text-white text-base tracking-tighter">VQC</span>
            </div>
            <div>
              <div className="text-sm font-black tracking-wider text-slate-100 uppercase">
                VQC v7.3.0
              </div>
              <div className="text-[10px] font-mono text-cyan-400 tracking-tight">
                Virtual QC & Advance Scout
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="p-2 space-y-1">
          {navItems.map((item) => {
            const isActive = activeTab === item.tab;
            return (
              <button
                key={item.tab}
                onClick={() => onSelectTab(item.tab)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded text-xs font-medium transition-all ${
                  isActive
                    ? 'bg-cyan-950/60 text-cyan-300 border border-cyan-700/50 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={isActive ? 'text-cyan-400' : 'text-slate-500'}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </div>
                {item.badge !== undefined && (
                  <span className="bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.2 font-mono text-[10px] rounded-full">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer Info, Coach Identity & Quick Actions */}
      <div className="p-3 border-t border-slate-800/80 bg-slate-950/30 space-y-2">
        {user && (
          <div className="bg-slate-900/90 border border-slate-800 rounded p-2 text-[11px] font-mono text-slate-300 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-cyan-400 font-bold flex items-center gap-1 truncate">
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{user.displayName || user.email || 'Coach'}</span>
              </div>
              <div className="text-[9px] text-slate-500 truncate">{user.email}</div>
            </div>
            <button
              onClick={() => void signOut()}
              className="p-1.5 rounded bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-300 border border-slate-700 transition shrink-0"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="bg-slate-900/80 border border-slate-800 rounded p-2 text-[11px] font-mono text-slate-400">
          <div className="text-slate-200 font-bold flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            Firestore + Vertex AI Active
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Evidence-First Architecture
          </div>
        </div>

        <button
          onClick={onResetDemoData}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 bg-slate-800/70 hover:bg-slate-800 text-slate-300 hover:text-white rounded text-[11px] font-mono border border-slate-700 transition"
          title="Opt-in: Load sample reference dataset into your Firestore workspace"
        >
          <RotateCcw className="w-3 h-3 text-cyan-400" />
          <span>Load Demo Reference Data</span>
        </button>
      </div>
    </aside>
  );
};
