import React, { useState, useEffect } from 'react';
import { Navigation, AppTab } from './components/Navigation';
import { UserTopBar } from './components/UserTopBar';
import { LocaleProvider, useLocale } from './i18n/LocaleContext';
import { Dashboard } from './pages/Dashboard';
import { Games } from './pages/Games';
import { FilmRoom } from './pages/FilmRoom';
import { QCQueue } from './pages/QCQueue';
import { AdvanceScout } from './pages/AdvanceScout';
import { TacticalIntelligence } from './pages/TacticalIntelligence';
import { BenchmarkCenter } from './pages/BenchmarkCenter';
import { CostIntelligence } from './pages/CostIntelligence';
import { TendencyEngineView } from './pages/TendencyEngineView';
import { VulnerabilitiesView } from './pages/VulnerabilitiesView';
import { GamePlanBoard } from './pages/GamePlanBoard';
import { PlayerProfilesView } from './pages/PlayerProfilesView';
import { SpecialTeamsView } from './pages/SpecialTeamsView';
import { OpponentsView } from './pages/OpponentsView';
import { ExportsView } from './pages/ExportsView';
import { SettingsView } from './pages/SettingsView';
import { TeamSettings } from './pages/TeamSettings';
import { PlaybookStudio } from './pages/PlaybookStudio';
import { CalendarView } from './pages/CalendarView';
import { Home } from './pages/Home';
import { LoginView } from './components/LoginView';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { api } from './api/client';
import { isPendingAuditSnapRecord } from '../server/types/football';
import { TeamContextProvider, extractInviteToken, useTeamContext } from './teams/TeamContext';
import { TeamAccess } from './pages/TeamAccess';
import { TeamThemeScope } from './teams/TeamTheme';
import { BrandLoading, TranslatedBrandLoading } from './components/BrandLoading';
import { useLoadingSceneHold } from './components/loadingScene';
import { ThemeProvider } from './theme/ThemeContext';

const TeamAccessGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { teams, loading, error, reloadTeams } = useTeamContext();
  const [dismissedInvite, setDismissedInvite] = useState(false);
  const hasInvite = Boolean(extractInviteToken(window.location.search));
  if (loading) return <TranslatedBrandLoading messageKey="Loading your teams..." />;
  if (error) return <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#060D1F] text-slate-300"><p>{error}</p><button onClick={() => void reloadTeams()} className="rounded border border-slate-700 px-4 py-2">Tentar novamente</button></div>;
  if (!teams.length || (hasInvite && !dismissedInvite)) {
    return <TeamAccess onContinue={() => setDismissedInvite(true)} />;
  }
  return <>{children}</>;
};

function AuthenticatedWorkspace() {
  const { user, loading, signOut } = useAuth();
  const { t } = useLocale();
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [filmRoomGameId, setFilmRoomGameId] = useState<string | null>(null);
  const [pendingQCCount, setPendingQCCount] = useState<number>(0);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // The loading scene stays on top until it has played once from start to finish, even when everything loaded sooner. It is an
  // OVERLAY, not a replacement of the app: the app keeps mounting and loading underneath, so the wait is the longer of the two,
  // never the sum (a replacement would delay the teams request until the scene ended).
  const holdScene = useLoadingSceneHold(loading);
  const sceneOverlay = holdScene ? (
    <div className="fixed inset-0 z-[100]">
      <BrandLoading message={t('Loading your teams...')} />
    </div>
  ) : null;

  useEffect(() => {
    document.title = 'VQC';
  }, []);

  useEffect(() => {
    if (user) {
      void checkPendingQC();
    }
  }, [activeTab, user]);

  const checkPendingQC = async () => {
    try {
      const snaps = await api.getSnaps();
      const count = snaps.filter((s) => isPendingAuditSnapRecord(s)).length;
      setPendingQCCount(count);
    } catch (err) {
      console.error('Failed to check pending QC:', err);
    }
  };

  if (loading) {
    return <BrandLoading message={t('Verifying Firebase Authentication session...')} />;
  }

  if (!user) {
    return <><LoginView />{sceneOverlay}</>;
  }

  const handleOpenFilmRoom = (gameId: string) => {
    setFilmRoomGameId(gameId);
    setActiveTab('games');
  };

  return (
    <>
    <TeamContextProvider>
      <TeamAccessGate>
      <TeamThemeScope>
    <div className="flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-[#060D1F] font-sans text-slate-100 lg:flex-row">
      {/* Sidebar Navigation */}
      <Navigation
        activeTab={filmRoomGameId ? 'games' : activeTab}
        onSelectTab={(tab) => {
          setFilmRoomGameId(null);
          setActiveTab(tab);
        }}
        pendingQCCount={pendingQCCount}
        userLabel={user.displayName || user.email || 'Coach'}
        onSignOut={() => { void signOut(); }}
      />

      {/* Main Content Area */}
      <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col lg:w-auto">
      <UserTopBar />
      <main className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain bg-slate-950 pb-[calc(var(--vqc-mobile-tabbar-height)+env(safe-area-inset-bottom))] [scrollbar-gutter:stable] lg:w-auto lg:overflow-hidden lg:pb-0">
        {bannerMessage && (
          <div className="bg-emerald-950 border-b border-emerald-700/80 px-4 py-2 text-xs font-mono text-emerald-300 flex items-center justify-between animate-fadeIn shrink-0">
            <span>✓ {bannerMessage}</span>
            <button onClick={() => setBannerMessage(null)} className="text-emerald-400 hover:text-white">
              ✕
            </button>
          </div>
        )}

        {filmRoomGameId ? (
          <FilmRoom
            selectedGameId={filmRoomGameId}
            onBackToGames={() => setFilmRoomGameId(null)}
          />
        ) : (
          <>
            {activeTab === 'home' && (
              <Home onNavigateToTab={(t) => setActiveTab(t)} onOpenFilmRoom={handleOpenFilmRoom} />
            )}
            {activeTab === 'dashboard' && (
              <Dashboard
                onNavigateToTab={(t) => setActiveTab(t)}
                onOpenFilmRoom={handleOpenFilmRoom}
              />
            )}
            {activeTab === 'calendar' && <CalendarView onOpenFilmRoom={handleOpenFilmRoom} />}
            {activeTab === 'games' && <Games onOpenFilmRoom={handleOpenFilmRoom} />}
            {activeTab === 'qc' && (
              <QCQueue
                onOpenFilmRoomSnap={(gameId) => {
                  setFilmRoomGameId(gameId);
                }}
              />
            )}
            {activeTab === 'advance-scout' && <AdvanceScout />}
            {activeTab === 'tactical-intelligence' && <TacticalIntelligence />}
            {activeTab === 'benchmark-center' && <BenchmarkCenter onOpenFilmRoom={handleOpenFilmRoom} />}
            {activeTab === 'cost-intelligence' && <CostIntelligence />}
            {activeTab === 'tendencies' && <TendencyEngineView />}
            {activeTab === 'vulnerabilities' && <VulnerabilitiesView />}
            {activeTab === 'game-plan' && <GamePlanBoard />}
            {activeTab === 'playbook' && <PlaybookStudio />}
            {activeTab === 'players' && <PlayerProfilesView />}
            {activeTab === 'special-teams' && <SpecialTeamsView />}
            {activeTab === 'opponents' && <OpponentsView />}
            {activeTab === 'exports' && <ExportsView />}
            {activeTab === 'settings' && <SettingsView />}
            {activeTab === 'team-settings' && <TeamSettings />}
          </>
        )}
      </main>
      </div>
    </div>
      </TeamThemeScope>
      </TeamAccessGate>
    </TeamContextProvider>
    {sceneOverlay}
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <LocaleProvider>
        <AuthProvider>
          <AuthenticatedWorkspace />
        </AuthProvider>
      </LocaleProvider>
    </ThemeProvider>
  );
}
