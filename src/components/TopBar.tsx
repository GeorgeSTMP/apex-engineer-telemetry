import type { AppView, SimConnectionStatus } from '../types/telemetry';
import type { LiveVoiceStatus, LiveVoiceTurnPhase } from '../utils/liveVoiceClient';
import { Play, Square, Radio, Settings, Cpu, PhoneCall, PhoneOff, SlidersHorizontal } from 'lucide-react';

interface TopBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  simDisplayName?: string;
  trackName?: string;
  carName?: string;
  sessionPopoverOpen?: boolean;
  onToggleSessionPopover?: () => void;
  isLiveRunning: boolean;
  externalStreamActive?: boolean;
  simStatus?: SimConnectionStatus;
  liveVoiceStatus?: LiveVoiceStatus;
  liveVoicePhase?: LiveVoiceTurnPhase;
  onToggleLiveVoice?: () => void;
  onToggleLive: () => void;
  onOpenSettings?: () => void;
  onOpenSimBridge?: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'pitwall', label: 'Pit Wall' },
  { id: 'cockpit', label: 'Drive HUD' },
  { id: 'telemetry', label: 'Telemetry' },
  { id: 'progress', label: 'Driver DNA' },
  { id: 'bridge', label: 'Car Setup' },
];

const VIEW_TITLES: Record<AppView, string> = {
  pitwall: 'Pit Wall',
  cockpit: 'Drive HUD',
  telemetry: 'Telemetry Lab',
  progress: 'Driver DNA',
  bridge: 'Setup Garage',
};

export function TopBar({
  activeView,
  onSelectView,
  simDisplayName = 'Le Mans Ultimate',
  trackName = '',
  carName = '',
  sessionPopoverOpen = false,
  onToggleSessionPopover,
  isLiveRunning,
  externalStreamActive = false,
  simStatus,
  liveVoiceStatus = 'disconnected',
  liveVoicePhase = 'idle',
  onToggleLiveVoice,
  onToggleLive,
  onOpenSettings,
  onOpenSimBridge,
}: TopBarProps) {
  const isVoiceActive = liveVoiceStatus === 'listening' || liveVoiceStatus === 'speaking';
  const isVoiceConnecting = liveVoiceStatus === 'connecting';
  const voiceLabel =
    liveVoiceStatus === 'speaking'
      ? 'Speaking · End'
      : liveVoiceStatus === 'listening'
        ? liveVoicePhase === 'user_speaking'
          ? 'Hearing · End'
          : liveVoicePhase === 'thinking'
            ? 'Thinking · End'
            : 'Live Mic · End'
        : isVoiceConnecting
          ? 'Connecting...'
          : 'Live Voice';

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0A0D13]/92 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 lg:px-8">
        {/* Left Zone: Mobile Brand OR Desktop Workbook Breadcrumb */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <a
            href="#pitwall"
            onClick={(e) => {
              e.preventDefault();
              onSelectView('pitwall');
            }}
            className="inline-flex lg:hidden items-center gap-1.5 font-display text-[15px] sm:text-base font-bold tracking-tight text-slate-100 whitespace-nowrap"
          >
            <img
              src="/icon.svg"
              alt=""
              width={20}
              height={20}
              className="h-5 w-5 rounded shrink-0"
            />
            <span>ApexEngineer</span>
          </a>

          <div className="hidden lg:flex min-w-0 items-center gap-2.5 text-sm">
            <span className="font-display text-base font-semibold text-slate-100 whitespace-nowrap">
              {VIEW_TITLES[activeView]}
            </span>
            {trackName && (
              <>
                <span className="text-slate-600" aria-hidden="true">/</span>
                <span className="truncate text-xs text-slate-400">{simDisplayName}</span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="truncate text-xs text-slate-300">{trackName}</span>
              </>
            )}
            {carName && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="truncate text-xs font-medium text-cyan-300">{carName}</span>
              </>
            )}
          </div>
        </div>

        {/* Right Zone: Quiet Voice Trigger + Single Primary CTA */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {onToggleSessionPopover && (
            <button
              type="button"
              onClick={onToggleSessionPopover}
              aria-expanded={sessionPopoverOpen}
              aria-label="Change Sim, Circuit or Car"
              className="inline-flex lg:hidden h-8 w-8 items-center justify-center rounded-md text-xs font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white cursor-pointer shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            </button>
          )}

          {onOpenSimBridge && (
            <button
              type="button"
              onClick={onOpenSimBridge}
              data-testid="topbar-sim-bridge-btn"
              title="Sim Bridge & Hardware Binding"
              aria-label="Sim Bridge and Test Lab"
              className="inline-flex lg:hidden h-8 w-8 items-center justify-center rounded-md text-xs text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 cursor-pointer shrink-0"
            >
              <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="topbar-settings-btn"
              title="Race Engineer Settings"
              aria-label="Race Engineer Settings"
              className="inline-flex lg:hidden h-8 w-8 items-center justify-center rounded-md text-xs text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 cursor-pointer shrink-0"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          {onToggleLiveVoice && (
            <button
              type="button"
              onClick={onToggleLiveVoice}
              data-testid="topbar-live-voice-btn"
              aria-pressed={isVoiceActive}
              aria-label={isVoiceActive ? 'End Live Voice radio' : 'Start Live Voice radio'}
              title={isVoiceActive ? 'End Live Voice session' : 'Start Live Voice radio with your race engineer'}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isVoiceActive
                  ? 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-300 font-semibold'
                  : isVoiceConnecting
                    ? 'border border-amber-400/40 bg-amber-500/15 text-amber-300 font-semibold'
                    : 'border border-white/[0.08] bg-white/[0.03] text-slate-300 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              {isVoiceActive ? (
                <PhoneOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <PhoneCall className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{voiceLabel}</span>
            </button>
          )}

          {externalStreamActive && simStatus?.connectionState !== 'in_pit' ? (
            <span
              data-testid="live-telemetry-badge"
              className="inline-flex h-8 items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300 whitespace-nowrap shrink-0"
            >
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {simStatus?.source === 'lmu-rest'
                  ? 'Live · LMU'
                  : simStatus?.source === 'shared-memory'
                    ? 'Live · Shared Mem'
                    : 'Live Sim'}
              </span>
            </span>
          ) : (
            <button
              type="button"
              onClick={onToggleLive}
              data-testid="toggle-practice-demo-btn"
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                isLiveRunning
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
              }`}
            >
              {isLiveRunning ? (
                <>
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Stop Demo</span>
                  <span className="sm:hidden">Stop</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Practice Demo</span>
                  <span className="sm:hidden">Demo</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Mobile Secondary Navigation Strip */}
      <nav
        aria-label="Mobile workbooks"
        className="flex lg:hidden items-center justify-between gap-0.5 overflow-x-auto border-t border-white/[0.06] px-2.5 py-1"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white/[0.09] text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
