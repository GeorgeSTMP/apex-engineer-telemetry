import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Keyboard,
  Play,
  Radio,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CoachSettings,
  DriverProfile,
  RadioProtocol,
  SimConnectionStatus,
  SimGameId,
} from '../types/telemetry';
import { SIM_GAMES } from '../data/circuitsAndCars';
import { RIG_SHORTCUT_SPECS, type ReadinessChecklistSummary } from '../engine/releaseUx';
import { getSimConnectionDiagnostic } from '../engine/uxGuidance';

interface QuickStartModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedSim: SimGameId;
  onSelectSim: (sim: SimGameId) => void;
  driverProfile: DriverProfile;
  onToggleNewToGame: (isNew: boolean) => void;
  settings: CoachSettings;
  onUpdateSettings: (patch: Partial<CoachSettings>) => void;
  simStatus: SimConnectionStatus;
  externalStreamActive: boolean;
  isLiveRunning: boolean;
  readiness: ReadinessChecklistSummary;
  desktopBundleAvailable?: boolean;
  onToggleLive: () => void;
  onTestAudio: () => void;
  onOpenSimBridge: () => void;
}

const VOICE_OPTIONS: Array<{ id: RadioProtocol; title: string; subtitle: string }> = [
  {
    id: 'coaching_detail',
    title: 'Coach Guidance',
    subtitle: 'Explains why & where you lose tenths.',
  },
  {
    id: 'pro_terse',
    title: 'Pro Race Direct',
    subtitle: 'Short calls only — brakes, gaps & box laps.',
  },
  {
    id: 'endurance_calm',
    title: 'Calm Endurance',
    subtitle: 'Low-chatter updates on fuel, VE & traffic.',
  },
];

function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <span className="relative inline-flex h-5 w-9 shrink-0 items-center">
      <input
        type="checkbox"
        aria-label={ariaLabel}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className="h-5 w-9 rounded-full bg-white/[0.12] transition-colors peer-checked:bg-cyan-500 peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-400/70"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4"
      />
    </span>
  );
}

export function QuickStartModal({
  isOpen,
  onClose,
  selectedSim,
  onSelectSim,
  driverProfile,
  onToggleNewToGame,
  settings,
  onUpdateSettings,
  simStatus,
  externalStreamActive,
  isLiveRunning,
  readiness,
  desktopBundleAvailable = false,
  onToggleLive,
  onTestAudio,
  onOpenSimBridge,
}: QuickStartModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isSimOnline = externalStreamActive || simStatus.gameRunning;
  const simDiagnostic = getSimConnectionDiagnostic(simStatus, externalStreamActive, isLiveRunning);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Start & Rig Shortcuts Guide"
      data-testid="quickstart-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/[0.09] bg-[#0F131C] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 pb-4 pt-6 sm:px-7">
          <div>
            <h2 className="font-display text-xl font-semibold tracking-tight text-slate-100">
              Quick Guide
            </h2>
            <p className="mt-1 text-[13px] text-slate-400">
              Get set up and hear your first callout in under a minute.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick start guide"
            data-testid="close-quickstart-btn"
            className="rounded-lg p-2 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* 3-Step Selector */}
        <div className="grid grid-cols-3 border-y border-white/[0.06] px-2 text-xs sm:px-5">
          {[
            { id: 1 as const, label: '1. Driver & Sim', shortLabel: '1. Driver' },
            { id: 2 as const, label: '2. Connect or Demo', shortLabel: '2. Connect' },
            { id: 3 as const, label: '3. Audio & Hotkeys', shortLabel: '3. Audio' },
          ].map((s) => {
            const active = step === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                data-testid={`quickstart-step-${s.id}`}
                className={`border-b-2 px-1.5 py-3 text-center text-xs font-medium transition-colors cursor-pointer truncate sm:px-2 ${
                  active
                    ? 'border-cyan-400 text-cyan-200'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="sm:hidden">{s.shortLabel}</span>
                <span className="hidden sm:inline">{s.label}</span>
              </button>
            );
          })}
        </div>

        {/* Step Body */}
        <div className="overflow-y-auto px-6 py-6 sm:px-7">
          {step === 1 && (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <div className="text-xs font-medium text-slate-300">Racing Simulator</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {SIM_GAMES.map((sim) => {
                    const selected = selectedSim === sim.id;
                    return (
                      <button
                        key={sim.id}
                        type="button"
                        onClick={() => onSelectSim(sim.id)}
                        className={`rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                          selected
                            ? 'border-cyan-400/60 bg-cyan-500/10 text-cyan-200'
                            : 'border-white/[0.07] bg-white/[0.02] text-slate-300 hover:border-white/[0.16]'
                        }`}
                      >
                        {sim.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-slate-300">Experience Level</div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    data-testid="quickstart-level-newcomer"
                    onClick={() => {
                      onToggleNewToGame(true);
                      onUpdateSettings({
                        preCornerCuesEnabled: false,
                        verbosity: 'minimal',
                        radioProtocol: 'endurance_calm',
                      });
                    }}
                    className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                      driverProfile.isNewToGame
                        ? 'border-cyan-400/60 bg-cyan-500/10'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="text-[13px] font-semibold text-slate-100">
                      Building Consistency
                    </div>
                    <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                      Calm after-corner tips (quiet inside braking zones), safer TC/ABS, instant spotter warnings.
                    </p>
                  </button>
                  <button
                    type="button"
                    data-testid="quickstart-level-competitive"
                    onClick={() => {
                      onToggleNewToGame(false);
                      onUpdateSettings({
                        preCornerCuesEnabled: true,
                        radioProtocol: 'coaching_detail',
                      });
                    }}
                    className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                      !driverProfile.isNewToGame
                        ? 'border-cyan-400/60 bg-cyan-500/10'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="text-[13px] font-semibold text-slate-100">
                      Competitive Pace
                    </div>
                    <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                      Pre-corner cues, late-apex rotation telemetry, undercut calls, and tenth-focused debriefs.
                    </p>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-slate-300">Engineer Radio Style</div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {VOICE_OPTIONS.map((opt) => {
                    const active = (settings.radioProtocol ?? 'coaching_detail') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({ radioProtocol: opt.id })}
                        className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-cyan-400/60 bg-cyan-500/10'
                            : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16]'
                        }`}
                      >
                        <div className="text-[13px] font-semibold text-slate-100">{opt.title}</div>
                        <div className="mt-1 text-xs text-slate-400 leading-relaxed">{opt.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="divide-y divide-white/[0.06]">
              <div className="space-y-3 pb-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <Radio
                      className={`h-4 w-4 ${isSimOnline ? 'text-emerald-400' : 'text-cyan-400'}`}
                      aria-hidden="true"
                    />
                    <span>
                      {isSimOnline
                        ? `${simStatus.gameName ?? 'Simulator'} Connected (${simStatus.connectionState})`
                        : 'Connect to Your Racing Sim'}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">Read-only · Zero DLL injection</span>
                </div>
                <p className="text-xs leading-relaxed text-slate-400">
                  Run the Windows desktop app once and launch your race. Car, track, fuel, virtual energy, and pit strategy sync automatically.
                </p>
                {simDiagnostic.mode === 'lmu_waiting_plugin' && simDiagnostic.fixSteps && (
                  <div
                    data-testid="quickstart-lmu-fix-card"
                    className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-100"
                  >
                    <div className="font-semibold text-amber-200">{simDiagnostic.title}</div>
                    <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-amber-100/90">
                      {simDiagnostic.fixSteps.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ol>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {desktopBundleAvailable ? (
                    <a
                      href="/api/download-desktop-bundle"
                      className="inline-flex h-9 items-center gap-2 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download Windows App (.zip)</span>
                    </a>
                  ) : (
                    <a
                      href="/api/bridge/script"
                      download="apex-engineer-bridge.mjs"
                      className="inline-flex h-9 items-center gap-2 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download Bridge Script (.mjs)</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSimBridge();
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] px-3.5 text-xs font-medium text-slate-200 hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <Cpu className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                    <span>USB Wheel &amp; Bridge</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-6">
                <div className="max-w-sm">
                  <div className="text-sm font-semibold text-emerald-300">
                    Try Instant Practice Demo
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    No game required — test live radio callouts, telemetry traces, and pit strategy in your browser.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="quickstart-toggle-demo-btn"
                  onClick={onToggleLive}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isLiveRunning
                      ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                      : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  }`}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isLiveRunning ? 'Stop Demo' : 'Start Practice Demo'}</span>
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                      <Volume2 className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                      <span>Test Engineer Audio</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Click once so your browser allows spoken callouts during races.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="quickstart-test-audio-btn"
                    onClick={onTestAudio}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Test Radio Voice</span>
                  </button>
                </div>

                <div className="divide-y divide-white/[0.05] border-y border-white/[0.06]">
                  <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
                    <span className="text-[13px] text-slate-200">Spoken radio callouts enabled</span>
                    <ToggleSwitch
                      checked={settings.voiceEnabled}
                      onChange={(next) => onUpdateSettings({ voiceEnabled: next })}
                      ariaLabel="Spoken radio callouts enabled"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
                    <span className="text-[13px] text-slate-200">Automatic pit tire &amp; damage calls</span>
                    <ToggleSwitch
                      checked={settings.autoSelectPitTires ?? true}
                      onChange={(next) => onUpdateSettings({ autoSelectPitTires: next })}
                      ariaLabel="Automatic pit tire and damage calls"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
                    <div>
                      <span className="block text-[13px] text-slate-200">Pre-corner braking cues</span>
                      <span className="block text-[11px] text-slate-400">
                        Turn off for calmer coaching after the corner (less distraction under braking).
                      </span>
                    </div>
                    <ToggleSwitch
                      checked={settings.preCornerCuesEnabled ?? true}
                      onChange={(next) => onUpdateSettings({ preCornerCuesEnabled: next })}
                      ariaLabel="Pre-corner braking cues"
                    />
                  </label>
                </div>

                <div
                  data-testid="quickstart-ptt-tip"
                  className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-xs leading-relaxed text-slate-300"
                >
                  <strong className="font-semibold text-cyan-300">Tip for steering wheel rigs:</strong>{' '}
                  Prefer <strong className="text-slate-100">Push-to-Talk</strong> (press <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[11px] text-cyan-200">V</kbd> or tap the mic button) instead of leaving an open mic — force-feedback wheel noise and pedals can trigger false speech.
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Keyboard className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                  <span>Hands-Free Hotkeys</span>
                </div>
                <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
                  {RIG_SHORTCUT_SPECS.map((sc) => (
                    <div
                      key={sc.key}
                      className="flex items-center justify-between border-b border-white/[0.05] py-2.5 text-xs"
                    >
                      <span className="text-slate-300">{sc.description}</span>
                      <kbd className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] font-medium text-cyan-300">
                        {sc.label}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] px-6 py-3.5 sm:px-7">
          <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
            <CheckCircle2
              className={`h-3.5 w-3.5 ${readiness.completedCount >= 2 ? 'text-emerald-400' : 'text-cyan-400'}`}
              aria-hidden="true"
            />
            <span>{readiness.completedCount}/3 checks ready</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              data-testid="quickstart-skip-btn"
              className="h-9 rounded-lg px-3 text-xs font-medium text-slate-400 hover:bg-white/[0.04] hover:text-slate-100 transition-colors cursor-pointer"
            >
              Skip for now
            </button>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
                className="h-9 rounded-lg border border-white/[0.1] px-3.5 text-xs font-medium text-slate-300 hover:bg-white/[0.05] hover:text-slate-100 transition-colors cursor-pointer"
              >
                Back
              </button>
            )}
            {step < 3 ? (
              <button
                type="button"
                data-testid="quickstart-next-btn"
                onClick={() => setStep((prev) => (prev === 1 ? 2 : 3))}
                className="h-9 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors cursor-pointer"
              >
                Next Step
              </button>
            ) : (
              <button
                type="button"
                data-testid="quickstart-finish-btn"
                onClick={() => {
                  if (!isLiveRunning && !externalStreamActive) {
                    onToggleLive();
                  }
                  onClose();
                }}
                className="h-9 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors cursor-pointer"
              >
                {isLiveRunning || externalStreamActive
                  ? 'Done'
                  : 'Start Practice Demo & Close'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
