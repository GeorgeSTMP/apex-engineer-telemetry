import {
  Activity,
  BookOpen,
  ChevronDown,
  Cpu,
  Gauge,
  LayoutDashboard,
  Settings,
  TrendingUp,
  Volume2,
  Wrench,
} from 'lucide-react';
import type { AppView, CarProfile, SimConnectionStatus, TrackProfile } from '../types/telemetry';
import type { ReadinessChecklistSummary } from '../engine/releaseUx';

interface SidebarNavProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  simDisplayName: string;
  track: TrackProfile;
  car: CarProfile;
  isLiveRunning: boolean;
  externalStreamActive: boolean;
  simStatus: SimConnectionStatus;
  sessionPhaseLabel?: string | null;
  aiPillLabel?: string;
  aiTone?: string;
  aiStatusLoaded?: boolean;
  readiness?: ReadinessChecklistSummary;
  sessionPopoverOpen: boolean;
  onToggleSessionPopover: () => void;
  onOpenSimBridge: () => void;
  onOpenSettings: () => void;
  onOpenQuickStart: () => void;
  onTestAudio?: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'pitwall', label: 'Pit Wall', icon: LayoutDashboard },
  { id: 'cockpit', label: 'Drive HUD', icon: Gauge },
  { id: 'telemetry', label: 'Telemetry', icon: Activity },
  { id: 'progress', label: 'Driver DNA', icon: TrendingUp },
  { id: 'bridge', label: 'Car Setup', icon: Wrench },
];

export function SidebarNav({
  activeView,
  onSelectView,
  simDisplayName,
  track,
  car,
  isLiveRunning,
  externalStreamActive,
  simStatus,
  sessionPhaseLabel,
  aiPillLabel,
  aiTone,
  aiStatusLoaded,
  readiness,
  sessionPopoverOpen,
  onToggleSessionPopover,
  onOpenSimBridge,
  onOpenSettings,
  onOpenQuickStart,
  onTestAudio,
}: SidebarNavProps) {
  const isOnTrack = externalStreamActive && simStatus.connectionState !== 'in_pit';
  const connectionText = isOnTrack
    ? sessionPhaseLabel
      ? `On track · ${sessionPhaseLabel}`
      : 'On track'
    : simStatus.gameRunning || externalStreamActive
      ? simStatus.connectionState === 'in_pit'
        ? `${simStatus.gameName ?? 'Simulator'} · Garage`
        : `${simStatus.gameName ?? 'Simulator'} · Menus`
      : isLiveRunning
        ? 'Demo Stint Active'
        : 'Standby · Ready';

  const connectionTone = isOnTrack
    ? 'text-emerald-400'
    : simStatus.gameRunning || externalStreamActive
      ? 'text-amber-300'
      : isLiveRunning
        ? 'text-cyan-300'
        : 'text-slate-400';

  return (
    <aside
      aria-label="Primary sidebar"
      className="hidden lg:flex lg:w-[236px] lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen lg:border-r lg:border-white/[0.07] lg:bg-[#080B10]"
    >
      {/* Brand Lockup */}
      <div className="flex h-14 shrink-0 items-center border-b border-white/[0.06] px-5">
        <a
          href="#pitwall"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('pitwall');
          }}
          className="inline-flex items-center gap-2.5 font-display text-[17px] font-bold tracking-tight text-slate-100 whitespace-nowrap"
        >
          <img
            src="/icon.svg"
            alt=""
            width={24}
            height={24}
            className="h-6 w-6 rounded-md shrink-0"
          />
          <span>ApexEngineer</span>
        </a>
      </div>

      {/* Vertical Navigation */}
      <div className="flex flex-1 flex-col justify-between overflow-y-auto px-3 py-5">
        <nav aria-label="Primary workbooks" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                data-testid={`nav-tab-${item.id}`}
                aria-current={active ? 'page' : undefined}
                className={`group relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  active
                    ? 'bg-white/[0.08] font-semibold text-white'
                    : 'font-medium text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-cyan-400"
                  />
                )}
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    active ? 'text-cyan-400' : 'text-slate-500 group-hover:text-slate-300'
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Quiet Rig & Quick Tools */}
        <div className="mt-6 space-y-1 border-t border-white/[0.06] pt-4">
          <button
            type="button"
            onClick={onOpenSimBridge}
            data-testid="sidebar-sim-bridge-btn"
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-400 transition-colors hover:bg-white/[0.04] hover:text-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Cpu className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <span>Connect Sim</span>
          </button>

          <button
            type="button"
            onClick={onOpenQuickStart}
            data-testid="open-quickstart-btn"
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-400 transition-colors hover:bg-white/[0.04] hover:text-slate-100 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <span>Quick Guide</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            data-testid="sidebar-settings-btn"
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-400 transition-colors hover:bg-white/[0.04] hover:text-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Settings className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <span>Settings</span>
          </button>
        </div>
      </div>

      {/* Bottom Active Session Card */}
      <div className="shrink-0 border-t border-white/[0.06] bg-[#0B0F18]/70 p-4 space-y-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="truncate">{simDisplayName}</span>
            <span className={`font-medium shrink-0 ${connectionTone}`} data-testid="sim-connection-readout">
              {connectionText}
            </span>
          </div>
          <div className="truncate text-[13px] font-semibold text-slate-100" title={car.name}>
            {car.name}
          </div>
          <div className="truncate text-xs text-slate-400" title={track.name}>
            {track.name}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleSessionPopover}
          aria-expanded={sessionPopoverOpen}
          data-testid="session-switcher-btn"
          className={`flex w-full items-center justify-between rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            sessionPopoverOpen
              ? 'border-cyan-400/50 bg-cyan-500/10 text-cyan-200'
              : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:border-white/20 hover:text-white'
          }`}
        >
          <span>Change Car / Track</span>
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${sessionPopoverOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>

        {aiStatusLoaded && aiPillLabel && (
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Voice AI</span>
            <span
              data-testid="ai-key-status-pill"
              className={
                aiTone === 'emerald'
                  ? 'text-emerald-400 font-medium'
                  : aiTone === 'amber'
                    ? 'text-amber-300 font-medium'
                    : aiTone === 'rose'
                      ? 'text-rose-400 font-medium'
                      : 'text-slate-400'
              }
            >
              {aiTone === 'emerald' ? 'Ready' : aiTone === 'slate' ? 'Offline Speech' : aiPillLabel}
            </span>
          </div>
        )}
      </div>
    </aside>
  );
}
