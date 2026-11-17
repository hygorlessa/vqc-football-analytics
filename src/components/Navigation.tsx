import React, {useState} from 'react';
import {
  ChevronLeft,ChevronRight,Film,ListChecks,Binoculars,TrendingUp,ShieldAlert,IdCard,Swords,ClipboardList,UsersRound,
  FileSpreadsheet,Settings,LayoutDashboard,BookOpen,CalendarDays,House,
  LogOut,ScanSearch,BarChart3,Menu,X
} from 'lucide-react';
import {APP_VERSION} from '../../server/types/football';
import {LanguageSelector,useLocale} from '../i18n/LocaleContext';
import {ThemeToggle} from './ThemeToggle';

export type AppTab =
  | 'dashboard' | 'games' | 'qc' | 'advance-scout'
  | 'tactical-intelligence' | 'benchmark-center'
  | 'cost-intelligence' | 'tendencies' | 'vulnerabilities'
  | 'players' | 'special-teams' | 'game-plan'
  | 'opponents' | 'exports' | 'settings' | 'team-settings' | 'playbook' | 'calendar' | 'home';

interface Props {
  activeTab:AppTab;
  onSelectTab:(tab:AppTab)=>void;
  pendingQCCount?:number;
  /** Mobile header only: the signed-in coach and sign out (on desktop they live in the top bar). */
  userLabel?:string;
  onSignOut?:()=>void;
}
/** Football field-goal uprights (lucide has none): base post, crossbar and two uprights. */
const FieldGoalPost:React.FC<{className?:string}>=({className})=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true"><path d="M12 22v-9M5 13h14M5 13V3M19 13V3"/></svg>;
const items:{tab:AppTab;label:string;icon:React.ReactNode}[]=[
  {tab:'home',label:'Start',icon:<House className="h-[18px] w-[18px]"/>},
  {tab:'dashboard',label:'Dashboard',icon:<LayoutDashboard className="h-[18px] w-[18px]"/>},
  {tab:'calendar',label:'Calendar',icon:<CalendarDays className="h-[18px] w-[18px]"/>},
  {tab:'games',label:'Games & Film',icon:<Film className="h-[18px] w-[18px]"/>},
  {tab:'qc',label:'QC Queue',icon:<ListChecks className="h-[18px] w-[18px]"/>},
  {tab:'advance-scout',label:'Advance Scout',icon:<Binoculars className="h-[18px] w-[18px]"/>},
  {tab:'tactical-intelligence',label:'Tactical Intelligence',icon:<ScanSearch className="h-[18px] w-[18px]"/>},
  {tab:'benchmark-center',label:'Benchmark Center',icon:<BarChart3 className="h-[18px] w-[18px]"/>},
  {tab:'tendencies',label:'Tendency Engine',icon:<TrendingUp className="h-[18px] w-[18px]"/>},
  {tab:'vulnerabilities',label:'Vulnerabilities',icon:<ShieldAlert className="h-[18px] w-[18px]"/>},
  {tab:'game-plan',label:'Game Plan Board',icon:<ClipboardList className="h-[18px] w-[18px]"/>},
  {tab:'playbook',label:'Playbook Studio',icon:<BookOpen className="h-[18px] w-[18px]"/>},
  {tab:'players',label:'Player Profiles',icon:<IdCard className="h-[18px] w-[18px]"/>},
  {tab:'special-teams',label:'Special Teams',icon:<FieldGoalPost className="h-[18px] w-[18px]"/>},
  {tab:'opponents',label:'Opponents',icon:<Swords className="h-[18px] w-[18px]"/>},
  {tab:'exports',label:'Exports (V4 / V5)',icon:<FileSpreadsheet className="h-[18px] w-[18px]"/>},
  {tab:'settings',label:'Config & Rules',icon:<Settings className="h-[18px] w-[18px]"/>},
  {tab:'team-settings',label:'Team & Staff RBAC',icon:<UsersRound className="h-[18px] w-[18px]"/>}
];
/** The menu is grouped by what the coach is doing: look at the film, study the opponent, build the plan, run the system. */
const groups:{label:string;tabs:AppTab[]}[]=[
  {label:'Overview',tabs:['home','dashboard','calendar']},
  {label:'Film',tabs:['games','qc']},
  {label:'Analysis',tabs:['advance-scout','tactical-intelligence','tendencies','vulnerabilities','players','special-teams','opponents']},
  {label:'Game plan',tabs:['game-plan','playbook']},
  {label:'System',tabs:['benchmark-center','exports','settings','team-settings']}
];
const mainTabs:AppTab[]=['home','games','qc','advance-scout'];
const labelFor=(tab:AppTab)=>items.find(i=>i.tab===tab)?.label||'VQC';
export const Navigation:React.FC<Props>=({
  activeTab,onSelectTab,pendingQCCount=0,userLabel,onSignOut
})=>{
  const {t}=useLocale();
  const [menuOpen,setMenuOpen]=useState(false);
  const [collapsed,setCollapsed]=useState<boolean>(()=>{
    try {
      return typeof window !== 'undefined' && localStorage.getItem('vqc_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const toggleCollapsed=()=>{
    setCollapsed(prev=>{
      const next=!prev;
      try {
        localStorage.setItem('vqc_sidebar_collapsed',String(next));
      } catch {}
      return next;
    });
  };
  const select=(tab:AppTab)=>{
    onSelectTab(tab);
    setMenuOpen(false);
  };
  /** One menu entry: neutral icon, a clear tinted state and an accent bar for the current page. */
  const entry=(tab:AppTab,compact:boolean)=>{
    const item=items.find(i=>i.tab===tab)!;
    const current=activeTab===tab;
    return (
      <button key={tab} type="button" onClick={()=>select(tab)}
        aria-current={current?'page':undefined}
        title={compact?t(item.label):undefined}
        className={`relative flex w-full min-h-11 items-center rounded-xl py-2 text-left text-sm font-medium transition-colors ${
          compact?'justify-center px-0':'justify-between gap-3 px-3'
        } ${current?'bg-white/10 text-white':'text-slate-300 hover:bg-white/5 hover:text-white'}`}>
        {current&&<span aria-hidden="true" className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-cyan-400"/>}
        <span className={`flex min-w-0 items-center ${compact?'justify-center':'gap-3'}`}>
          <span className={`shrink-0 ${current?'text-cyan-300':'text-slate-400'}`}>{item.icon}</span>
          {!compact&&<span className="truncate">{t(item.label)}</span>}
        </span>
        {!compact&&tab==='qc'&&pendingQCCount>0&&
          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-200">
            {pendingQCCount}
          </span>}
        {compact&&tab==='qc'&&pendingQCCount>0&&
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-400"/>}
      </button>
    );
  };
  const groupedEntries=(compact:boolean)=>groups.map((group,index)=>(
    <div key={group.label} className={index===0?'':compact?'mt-3 border-t border-white/10 pt-3':'mt-5'}>
      {!compact&&<div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t(group.label)}</div>}
      <div className="space-y-0.5">{group.tabs.map(tab=>entry(tab,compact))}</div>
    </div>
  ));
  // Language and service status live at the end of the scrolling menu (the signed-in user is in the top bar).
  const extras=(
    <div className="mt-6 space-y-2 border-t border-white/10 pt-4">
      <div className="rounded-xl border border-white/10 bg-white/5 p-2"><LanguageSelector /></div>
      <ThemeToggle className="w-full justify-between"/>
      <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs leading-relaxed text-slate-400">
        <span className="block font-semibold text-slate-300">{t('Service status not verified')}</span>
        {t('Firestore and Vertex require a session, permissions and environment validation.')}
      </div>
    </div>
  );
  const navList=(mobile:boolean)=>(
    <nav className={mobile?'p-3':'flex-1 overflow-y-auto p-3'}
         aria-label={mobile?t('All sections'):t('Main navigation')}>
      {groupedEntries(false)}
      {extras}
    </nav>
  );
  return <>
    <header className="z-20 flex h-[var(--vqc-mobile-header-height)] shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0B132B] px-3 lg:hidden"
      aria-label="Cabeçalho móvel VQC">
      <span className="flex min-w-0 items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500 text-xs font-black text-white">VQC</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-white">Virtual QC</span>
          {userLabel
            ? <span className="block truncate text-xs font-medium text-slate-400">{userLabel}</span>
            : <span className="block text-xs font-medium text-slate-400">Virtual Quality Control</span>}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {onSignOut&&<button type="button" onClick={onSignOut}
          aria-label={t("Sign out")} title={t("Sign out")}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 text-slate-300">
          <LogOut className="h-4 w-4"/>
        </button>}
        <button type="button" onClick={()=>setMenuOpen(true)}
          aria-label={t("Open all sections")} aria-expanded={menuOpen}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 text-white">
          <Menu className="h-5 w-5"/>
        </button>
      </span>
    </header>
    <aside className={`hidden h-full w-64 shrink-0 flex-col border-r border-white/10 bg-[#0B132B] lg:flex transition-all duration-300 ${collapsed ? '!w-16' : ''}`}
      aria-label="Menu desktop VQC">
      <div className={`flex items-center border-b border-white/10 p-3 ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed && (
          <div className="flex min-w-0 items-center gap-2.5 pr-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500 text-xs font-black text-white">VQC</span>
            <div className="min-w-0">
              <span className="block truncate text-sm font-semibold text-white">Virtual QC</span>
              <span className="block truncate text-[11px] text-slate-400">Advance Scout · v{APP_VERSION}</span>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 transition hover:border-cyan-500 hover:text-cyan-300"
          title={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
          aria-label={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto p-3" aria-label={t('Main navigation')}>
        {groupedEntries(collapsed)}
        {!collapsed && extras}
      </nav>
    </aside>
    <nav aria-label={t("Mobile quick navigation")}
      className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(var(--vqc-mobile-tabbar-height)+env(safe-area-inset-bottom))] grid-cols-5 border-t border-white/10 bg-[#0B132B] pb-[env(safe-area-inset-bottom)] lg:hidden">
      {mainTabs.map(tab=>{
        const item=items.find(x=>x.tab===tab)!;
        return <button type="button" key={tab} onClick={()=>select(tab)}
          aria-label={t(item.label)} aria-current={activeTab===tab?'page':undefined}
          className={`flex min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-medium ${activeTab===tab?'text-cyan-300':'text-slate-400'}`}>
          {item.icon}
          <span className="truncate max-w-full px-1">{tab==='advance-scout'?t('Scout'):tab==='home'?t('Start'):tab==='dashboard'?t('Overview'):tab==='games'?t('Films'):t('QC')}</span>
        </button>;
      })}
      <button type="button" onClick={()=>setMenuOpen(true)} aria-label={t("All sections")}
        className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-300">
        <Menu className="h-[18px] w-[18px]"/><span>{t('More')}</span>
      </button>
    </nav>
    {menuOpen&&<div className="fixed inset-0 z-50 lg:hidden">
      <button type="button" className="absolute inset-0 bg-black/75"
        onClick={()=>setMenuOpen(false)} aria-label={t("Close menu")}/>
      <aside role="dialog" aria-modal="true" aria-label={t("All sections")}
        className="absolute inset-y-0 right-0 flex w-[min(88vw,360px)] flex-col overflow-hidden border-l border-white/10 bg-[#0B132B] shadow-2xl">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-4">
          <span className="font-semibold text-white">{t('VQC navigation')}</span>
          <button type="button" onClick={()=>setMenuOpen(false)} aria-label={t("Close menu")}
            className="flex h-11 w-11 items-center justify-center text-slate-200">
            <X className="h-5 w-5"/>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{navList(true)}</div>
      </aside>
    </div>}
  </>;
};
