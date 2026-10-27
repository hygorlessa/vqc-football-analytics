import React, {useState} from 'react';
import {
  Film,ShieldCheck,Compass,TrendingUp,Target,Users,Flag,
  FileSpreadsheet,Settings,LayoutDashboard,RotateCcw,Sparkles,
  LogOut,UserCheck,ScanSearch,BarChart3,Wallet,Menu,X
} from 'lucide-react';
import {useAuth} from '../auth/AuthContext';
import {LanguageSelector,useLocale} from '../i18n/LocaleContext';

export type AppTab =
  | 'dashboard' | 'games' | 'qc' | 'advance-scout'
  | 'tactical-intelligence' | 'benchmark-center'
  | 'cost-intelligence' | 'tendencies' | 'vulnerabilities'
  | 'players' | 'special-teams' | 'game-plan'
  | 'opponents' | 'exports' | 'settings';

interface Props {
  activeTab:AppTab;
  onSelectTab:(tab:AppTab)=>void;
  pendingQCCount?:number;
  onResetDemoData:()=>void;
}
const items:{tab:AppTab;label:string;icon:React.ReactNode}[]=[
  {tab:'dashboard',label:'Dashboard',icon:<LayoutDashboard className="h-4 w-4"/>},
  {tab:'games',label:'Games & Film',icon:<Film className="h-4 w-4"/>},
  {tab:'qc',label:'QC Queue',icon:<ShieldCheck className="h-4 w-4"/>},
  {tab:'advance-scout',label:'Advance Scout',icon:<Compass className="h-4 w-4"/>},
  {tab:'tactical-intelligence',label:'Tactical Intelligence',icon:<ScanSearch className="h-4 w-4"/>},
  {tab:'benchmark-center',label:'Benchmark Center',icon:<BarChart3 className="h-4 w-4"/>},
  {tab:'cost-intelligence',label:'Cost & Token Intelligence',icon:<Wallet className="h-4 w-4"/>},
  {tab:'tendencies',label:'Tendency Engine',icon:<TrendingUp className="h-4 w-4"/>},
  {tab:'vulnerabilities',label:'Vulnerabilities',icon:<Target className="h-4 w-4"/>},
  {tab:'game-plan',label:'Game Plan Board',icon:<Sparkles className="h-4 w-4"/>},
  {tab:'players',label:'Player Profiles',icon:<Users className="h-4 w-4"/>},
  {tab:'special-teams',label:'Special Teams',icon:<Flag className="h-4 w-4"/>},
  {tab:'opponents',label:'Opponents',icon:<Users className="h-4 w-4"/>},
  {tab:'exports',label:'Exports (V4 / V5)',icon:<FileSpreadsheet className="h-4 w-4"/>},
  {tab:'settings',label:'Config & Rules',icon:<Settings className="h-4 w-4"/>}
];
const mainTabs:AppTab[]=['dashboard','games','qc','advance-scout'];
const labelFor=(tab:AppTab)=>items.find(i=>i.tab===tab)?.label||'VQC';
export const Navigation:React.FC<Props>=({
  activeTab,onSelectTab,pendingQCCount=0,onResetDemoData
})=>{
  const {user,signOut}=useAuth();
  const {t}=useLocale();
  const [menuOpen,setMenuOpen]=useState(false);
  const select=(tab:AppTab)=>{
    onSelectTab(tab);
    setMenuOpen(false);
  };
  const navList=(mobile:boolean)=>(
    <nav className={mobile?'grid grid-cols-1 gap-1 p-3':'flex-1 space-y-1 overflow-y-auto p-2'}
         aria-label={mobile?t('All sections'):t('Main navigation')}>
      {items.map(item=>(
        <button key={item.tab} type="button" onClick={()=>select(item.tab)}
          aria-current={activeTab===item.tab?'page':undefined}
          className={`flex w-full min-h-11 items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${activeTab===item.tab?
          'border-cyan-700/70 bg-cyan-950/60 text-cyan-200':
          'border-transparent text-slate-300 hover:bg-slate-800'}`}>
          <span className="flex min-w-0 items-center gap-3">
            <span className="shrink-0 text-cyan-400">{item.icon}</span>
            <span className="truncate">{t(item.label)}</span>
          </span>
          {item.tab==='qc'&&pendingQCCount>0&&
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-amber-200">
              {pendingQCCount}
            </span>}
        </button>
      ))}
    </nav>
  );
  const footer=(
    <div className="shrink-0 space-y-2 border-t border-slate-800 p-3">
      {user&&<div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 p-2">
        <div className="min-w-0">
          <span className="flex items-center gap-2 truncate text-xs text-cyan-300">
            <UserCheck className="h-4 w-4 shrink-0"/>
            <span className="truncate">{user.displayName||user.email||'Coach'}</span>
          </span>
          <span className="block truncate text-[10px] text-slate-500">{user.email}</span>
        </div>
        <button type="button" onClick={()=>{setMenuOpen(false);void signOut();}}
          className="min-h-11 min-w-11 rounded-lg border border-slate-700 p-3 text-slate-300"
          aria-label={t("Sign out")} title={t("Sign out")}>
          <LogOut className="h-4 w-4"/>
        </button>
      </div>}
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-2"><LanguageSelector /></div>
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-[10px] text-slate-400">
        <span className="block font-bold text-slate-300">{t('Service status not verified')}</span>
        {t('Firestore and Vertex require a session, permissions and environment validation.')}
      </div>
      <button type="button" onClick={()=>{
        setMenuOpen(false);
        if(window.confirm(t('Load demo data in this workspace? This may modify reference records for this user.')))onResetDemoData();
      }}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200">
        <RotateCcw className="h-4 w-4 text-cyan-300"/> {t('Load reference data')}
      </button>
    </div>
  );
  return <>
    <header className="z-20 flex h-[var(--vqc-mobile-header-height)] shrink-0 items-center justify-between gap-3 border-b border-slate-800 bg-[#0B132B] px-3 lg:hidden"
      aria-label="Cabeçalho móvel VQC">
      <span className="flex min-w-0 items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-emerald-600 text-xs font-black">VQC</span>
        <span className="min-w-0">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-cyan-400">Virtual Quality Control</span>
          <span className="block truncate text-sm font-bold text-white">{t(labelFor(activeTab))}</span>
        </span>
      </span>
      <button type="button" onClick={()=>setMenuOpen(true)}
        aria-label={t("Open all sections")} aria-expanded={menuOpen}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-700 text-white">
        <Menu className="h-5 w-5"/>
      </button>
    </header>
    <aside className="hidden h-full w-64 shrink-0 flex-col border-r border-slate-800 bg-[#0B132B] lg:flex"
      aria-label="Menu desktop VQC">
      <div className="border-b border-slate-800 p-4">
        <span className="font-black text-white">VQC 7.3</span>
        <span className="block text-[10px] text-cyan-400">Virtual QC & Advance Scout</span>
      </div>
      {navList(false)}
      {footer}
    </aside>
    <nav aria-label={t("Mobile quick navigation")}
      className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(var(--vqc-mobile-tabbar-height)+env(safe-area-inset-bottom))] grid-cols-5 border-t border-slate-700 bg-[#0B132B] pb-[env(safe-area-inset-bottom)] lg:hidden">
      {mainTabs.map(tab=>{
        const item=items.find(x=>x.tab===tab)!;
        return <button type="button" key={tab} onClick={()=>select(tab)}
          aria-label={t(item.label)} aria-current={activeTab===tab?'page':undefined}
          className={`flex min-w-0 flex-col items-center justify-center gap-1 text-[10px] ${activeTab===tab?'text-cyan-300':'text-slate-400'}`}>
          {item.icon}
          <span className="truncate max-w-full px-1">{tab==='advance-scout'?'Scout':tab==='dashboard'?'Home':tab==='games'?'Film':'QC'}</span>
        </button>;
      })}
      <button type="button" onClick={()=>setMenuOpen(true)} aria-label={t("All sections")}
        className="flex flex-col items-center justify-center gap-1 text-[10px] text-slate-300">
        <Menu className="h-4 w-4"/><span>{t('More')}</span>
      </button>
    </nav>
    {menuOpen&&<div className="fixed inset-0 z-50 lg:hidden">
      <button type="button" className="absolute inset-0 bg-black/75"
        onClick={()=>setMenuOpen(false)} aria-label={t("Close menu")}/>
      <aside role="dialog" aria-modal="true" aria-label={t("All sections")}
        className="absolute inset-y-0 right-0 flex w-[min(88vw,360px)] flex-col overflow-hidden border-l border-slate-700 bg-[#0B132B] shadow-2xl">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-700 px-4">
          <span className="font-bold text-white">{t('VQC navigation')}</span>
          <button type="button" onClick={()=>setMenuOpen(false)} aria-label={t("Close menu")}
            className="flex h-11 w-11 items-center justify-center text-slate-200">
            <X className="h-5 w-5"/>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{navList(true)}</div>
        {footer}
      </aside>
    </div>}
  </>;
};
