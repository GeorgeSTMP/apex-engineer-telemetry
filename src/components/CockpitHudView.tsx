import { useMemo, useState } from 'react';
import {
  PhoneCall,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
  ArrowLeft,
  Minimize2,
  Maximize2,
  Check,
  PictureInPicture2,
  AlertTriangle,
  Smartphone,
} from 'lucide-react';
import type {
  CarProfile,
  CoachCallout,
  CoachSettings,
  CornerDefinition,
  PitStrategyPlan,
  SimConnectionStatus,
  TelemetryFrame,
  TrackProfile,
} from '../types/telemetry';
import { interpolateTrackPoint } from '../data/circuitsAndCars';
import { formatCornerLabel, formatDelta } from '../engine/coachRules';
import { computeShiftLights } from '../engine/hmiAudio';
import { buildGlanceableCue, getDeltaGlowState, getSpotterBarState } from '../engine/uxGuidance';
import { playEarcon } from '../utils/radioAudio';
import type { LiveVoiceStatus, LiveVoiceTurnPhase } from '../utils/liveVoiceClient';
import { CompanionHudModal } from './CompanionHudModal';

export interface LivePedalTraceSample {
  throttle: number;
  brake: number;
  refThrottle?: number;
  refBrake?: number;
}

interface CockpitHudViewProps {
  track: TrackProfile;
  car: CarProfile;
  frame: TelemetryFrame;
  activeCorner: CornerDefinition | null;
  upcomingCorner: CornerDefinition;
  pitStrategy: PitStrategyPlan;
  callouts: CoachCallout[];
  recentPedalTrace: LivePedalTraceSample[];
  isLiveRunning: boolean;
  externalStreamActive: boolean;
  simStatus?: SimConnectionStatus;
  settings: CoachSettings;
  liveVoiceStatus: LiveVoiceStatus;
  liveVoicePhase?: LiveVoiceTurnPhase;
  isAskingEngineer: boolean;
  onToggleLiveVoice: () => void;
  onUpdateSettings: (patch: Partial<CoachSettings>) => void;
  onAskEngineer: (question: string) => Promise<void>;
  onOpenPitWall: () => void;
  isChromelessOverlay?: boolean;
  onToggleChromelessOverlay?: () => void;
  pitCallConfirmed?: boolean;
  onConfirmPitCall?: () => void;
}

export function CockpitHudView({
  track,
  car,
  frame,
  activeCorner,
  upcomingCorner,
  pitStrategy,
  callouts,
  recentPedalTrace,
  isLiveRunning,
  externalStreamActive,
  simStatus,
  settings,
  liveVoiceStatus,
  liveVoicePhase = 'idle',
  isAskingEngineer,
  onToggleLiveVoice,
  onUpdateSettings,
  onAskEngineer,
  onOpenPitWall,
  isChromelessOverlay = false,
  onToggleChromelessOverlay,
  pitCallConfirmed = false,
  onConfirmPitCall,
}: CockpitHudViewProps) {
  const [questionInput, setQuestionInput] = useState('');
  const [companionOpen, setCompanionOpen] = useState(false);
  const [hudScale, setHudScale] = useState<'90' | '100' | '105'>(() => {
    try {
      const saved = window.localStorage.getItem('apexEngineer.hudScale.v1');
      if (saved === '115') return '105';
      if (saved === '90' || saved === '100' || saved === '105') return saved;
    } catch {
      // ignore storage errors
    }
    return '100';
  });
  const [hudOpacity, setHudOpacity] = useState<'65' | '85' | '100'>(() => {
    try {
      const saved = window.localStorage.getItem('apexEngineer.hudOpacity.v1');
      if (saved === '65' || saved === '85' || saved === '100') return saved;
    } catch {
      // ignore storage errors
    }
    return '100';
  });

  const handleSetScale = (next: '90' | '100' | '105') => {
    setHudScale(next);
    try {
      window.localStorage.setItem('apexEngineer.hudScale.v1', next);
    } catch {
      // ignore
    }
  };

  const handleSetOpacity = (next: '65' | '85' | '100') => {
    setHudOpacity(next);
    try {
      window.localStorage.setItem('apexEngineer.hudOpacity.v1', next);
    } catch {
      // ignore
    }
  };

  const [hudMinimal, setHudMinimal] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('apexEngineer.hudMinimal.v1') === '1';
    } catch {
      return false;
    }
  });

  const handleToggleMinimal = () => {
    setHudMinimal((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('apexEngineer.hudMinimal.v1', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const isInGarageNow = Boolean(
    (settings.autoPitModeEnabled ?? true) &&
      (simStatus?.gameRunning || externalStreamActive) &&
      (simStatus?.connectionState === 'in_pit' || (externalStreamActive && frame.inPitOrGarage))
  );

  const carPoint = interpolateTrackPoint(track, frame.lapDistPct);
  const rpmPct = Math.min(100, Math.round((frame.rpm / Math.max(1, frame.maxRpm)) * 100));
  const shiftLights = useMemo(
    () =>
      computeShiftLights(
        frame.rpm,
        frame.maxRpm,
        Boolean(isInGarageNow && frame.speedKmh >= 5 && frame.speedKmh <= 72)
      ),
    [frame.rpm, frame.maxRpm, isInGarageNow, frame.speedKmh]
  );
  const pitOverspeed = Boolean(isInGarageNow && frame.speedKmh > 62);
  const latestCallout = callouts[0];

  const pedalPaths = useMemo(() => {
    const samples: LivePedalTraceSample[] =
      recentPedalTrace.length >= 2
        ? recentPedalTrace
        : Array.from({ length: 20 }, () => ({
            throttle: frame.throttle,
            brake: frame.brake,
            refThrottle: frame.throttle,
            refBrake: frame.brake,
          }));
    const w = 520;
    const h = 88;
    const stepX = w / Math.max(1, samples.length - 1);
    const buildPath = (getter: (s: LivePedalTraceSample) => number) =>
      samples
        .map((s, i) => {
          const x = i * stepX;
          const y = h - 6 - Math.min(1, Math.max(0, getter(s))) * (h - 12);
          return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ');

    const hasRef = samples.some((s) => typeof s.refThrottle === 'number' || typeof s.refBrake === 'number');
    return {
      w,
      h,
      thrPath: buildPath((s) => s.throttle),
      brkPath: buildPath((s) => s.brake),
      refThrPath: hasRef ? buildPath((s) => s.refThrottle ?? 0) : '',
      refBrkPath: hasRef ? buildPath((s) => s.refBrake ?? 0) : '',
      hasOverlapNow: frame.throttle > 0.12 && frame.brake > 0.12,
    };
  }, [recentPedalTrace, frame.throttle, frame.brake]);

  const focusHeading = isInGarageNow
    ? 'In Garage / Pit Lane'
    : !externalStreamActive && !isLiveRunning
      ? 'Ready on Grid'
      : formatCornerLabel(activeCorner || upcomingCorner, 'en');

  const glanceCue = buildGlanceableCue(frame, track, activeCorner, upcomingCorner, {
    isLiveRunning,
    externalStreamActive,
    inGarage: isInGarageNow,
  });
  const deltaGlow = getDeltaGlowState(frame.deltaSec);
  const spotter = getSpotterBarState(frame);
  const scaleClass =
    hudScale === '105'
      ? 'origin-top scale-[1.05]'
      : hudScale === '90'
        ? 'origin-top scale-[0.90]'
        : '';
  const opacityClass =
    hudOpacity === '65'
      ? 'opacity-[0.65]'
      : hudOpacity === '85'
        ? 'opacity-[0.85]'
        : 'opacity-100';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = questionInput.trim();
    if (!trimmed || isAskingEngineer) return;
    setQuestionInput('');
    await onAskEngineer(trimmed);
  };

  return (
    <div
      className={`mx-auto flex max-w-5xl flex-col gap-5 transition-opacity duration-150 ${scaleClass} ${opacityClass}`}
      data-testid="cockpit-hud-view"
    >
      {/* Flat Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
        <div className="flex min-w-0 items-center gap-3">
          {isChromelessOverlay && (
            <button
              type="button"
              onClick={onOpenPitWall}
              data-testid="cockpit-back-pitwall-btn"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Coach</span>
            </button>
          )}
          <div className="min-w-0">
            <div className="truncate font-display text-base font-semibold text-slate-100">
              {focusHeading}
            </div>
            <div
              data-testid="hud-glanceable-cue"
              className={`truncate font-mono text-xs font-semibold tracking-wide ${
                glanceCue.tone === 'brake'
                  ? 'text-rose-400'
                  : glanceCue.tone === 'apex'
                    ? 'text-amber-300'
                    : glanceCue.tone === 'exit'
                      ? 'text-emerald-400'
                      : 'text-slate-400'
              }`}
            >
              {glanceCue.text}
            </div>
          </div>
        </div>

        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-xs tabular-nums">
          {!hudMinimal && (
            <>
              <div>
                <span className="text-slate-500">Lap </span>
                <span className="font-semibold text-slate-100" data-testid="live-lap-number">
                  {frame.lapNumber}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Fuel </span>
                <span className="font-semibold text-slate-100">
                  {frame.fuelLiters.toFixed(1)}L ({pitStrategy.lapsOfFuelLeft.toFixed(1)} laps)
                </span>
              </div>
              {car.carClass === 'Hypercar' && typeof frame.virtualEnergyPct === 'number' && (
                <div data-testid="live-ve-pct">
                  <span className="text-slate-500">VE </span>
                  <span
                    className={`font-semibold ${
                      frame.virtualEnergyPct <= 15 ? 'text-rose-400' : 'text-cyan-300'
                    }`}
                  >
                    {Math.round(frame.virtualEnergyPct)}%
                  </span>
                </div>
              )}
              <div>
                <span className="text-slate-500">
                  {pitStrategy.crashAlertActive || pitStrategy.pitNeededThisRace ? 'Box ' : 'Plan '}
                </span>
                <span
                  data-testid="cockpit-box-call"
                  className={
                    pitStrategy.crashAlertActive
                      ? 'font-bold text-rose-400'
                      : pitStrategy.pitNeededThisRace
                        ? 'font-semibold text-cyan-300'
                        : 'font-semibold text-emerald-400'
                  }
                >
                  {pitStrategy.crashAlertActive
                    ? 'BOX NOW'
                    : pitStrategy.pitNeededThisRace
                      ? `L${pitStrategy.recommendedPitLap}`
                      : `No Stop · L${pitStrategy.raceLengthLaps}`}
                </span>
              </div>
              <div data-testid="cockpit-pit-tire-call" className="flex items-center gap-2">
                <span>
                  <span className="text-slate-500">MFD </span>
                  <span className="font-semibold text-cyan-300">{pitStrategy.pitTireCallHeadline}</span>
                </span>
                {onConfirmPitCall && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!pitCallConfirmed) playEarcon('pit_confirm', 0.9);
                      onConfirmPitCall();
                    }}
                    data-testid="hud-pit-confirm-btn"
                    className={`inline-flex h-6 items-center gap-1 rounded border px-2 font-sans text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      pitCallConfirmed
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                    }`}
                  >
                    {pitCallConfirmed && <Check className="h-3 w-3" aria-hidden="true" />}
                    <span>{pitCallConfirmed ? 'COPY · CONFIRMED' : 'COPY'}</span>
                  </button>
                )}
              </div>
            </>
          )}
          <span
            className={`font-semibold ${
              frame.flagState === 'yellow'
                ? 'text-amber-400'
                : frame.flagState === 'blue'
                  ? 'text-cyan-300'
                  : 'text-emerald-400'
            }`}
          >
            {frame.flagState === 'yellow'
              ? 'YELLOW'
              : frame.flagState === 'blue'
                ? 'BLUE'
                : 'GREEN'}
          </span>
          <button
            type="button"
            onClick={handleToggleMinimal}
            aria-pressed={hudMinimal}
            data-testid="hud-minimal-toggle"
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 font-sans text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
              hudMinimal
                ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
            }`}
          >
            {hudMinimal ? <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{hudMinimal ? 'Full HUD' : 'Overlay'}</span>
          </button>
          {onToggleChromelessOverlay && (
            <button
              type="button"
              onClick={onToggleChromelessOverlay}
              aria-pressed={isChromelessOverlay}
              data-testid="hud-popout-toggle"
              className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 font-sans text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                isChromelessOverlay
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              <PictureInPicture2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isChromelessOverlay ? 'Exit Focus' : 'Focus'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCompanionOpen(true)}
            data-testid="hud-companion-qr-btn"
            title="Scan QR code to open Drive HUD on your phone or tablet"
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 font-sans text-xs font-medium text-slate-300 hover:bg-white/[0.07] hover:text-cyan-200 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Phone / Tablet</span>
          </button>
        </div>
      </div>

      {/* Automatic Pit Mode Context Strip (when inside pit lane / garage) */}
      {isInGarageNow && (
        <section
          data-testid="hud-pit-mode-panel"
          className={`rounded-xl border p-4 ${
            pitOverspeed
              ? 'border-rose-500/60 bg-rose-500/12'
              : 'border-amber-400/40 bg-amber-500/[0.07]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 font-mono text-xs font-bold tracking-wider ${
                  pitOverspeed ? 'bg-rose-500 text-slate-950' : 'bg-amber-400 text-slate-950'
                }`}
              >
                {pitOverspeed && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{pitOverspeed ? 'SLOW DOWN · PIT SPEED' : 'PIT LIMITER · 60 KM/H'}</span>
              </div>
              <span className="font-mono text-lg font-bold tabular-nums text-slate-100">
                {Math.round(frame.speedKmh)} <span className="text-xs font-normal text-slate-400">km/h</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
              <span>
                <span className="text-slate-400">Fuel </span>
                <span className="font-semibold text-slate-100">
                  +{Math.round(pitStrategy.fuelToAddLiters)}L
                </span>
              </span>
              {car.carClass === 'Hypercar' && (
                <span>
                  <span className="text-slate-400">VE </span>
                  <span className="font-semibold text-cyan-300">100%</span>
                </span>
              )}
              <span>
                <span className="text-slate-400">Tires </span>
                <span className="font-semibold text-amber-200">{pitStrategy.pitTireCallHeadline}</span>
              </span>
              <span>
                <span className="text-slate-400">Repairs </span>
                <span className="font-semibold text-slate-100">
                  {pitStrategy.crashAlertActive ? 'ON (Damage)' : 'OFF'}
                </span>
              </span>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/[0.08] pt-2 text-[11px] text-slate-300">
            <span>1. Confirm MFD fuel & tire set</span>
            <span>2. Hold 58–60 km/h on entry line</span>
            <span>3. Release limiter cleanly at pit exit cone</span>
          </div>
        </section>
      )}

      {/* Side Spotter Alert Strip (appears only when alongside or closing fast) */}
      {spotter.headline && (
        <div
          role="alert"
          data-testid="hud-spotter-banner"
          className={`flex items-center justify-center rounded-lg border px-4 py-1.5 font-mono text-xs font-bold tracking-widest ${
            spotter.threeWide
              ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
              : spotter.left || spotter.right
                ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                : 'border-cyan-400/50 bg-cyan-500/10 text-cyan-200'
          }`}
        >
          {spotter.headline}
        </div>
      )}

      {/* Primary Driver Focal Plane */}
      <div className="relative grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Racelab-style Left/Right Peripheral Spotter Bars */}
        <div
          aria-hidden="true"
          data-testid="hud-spotter-left-bar"
          className={`pointer-events-none hidden lg:block absolute -left-2.5 top-2 bottom-2 w-1.5 rounded-full transition-colors ${
            spotter.threeWide
              ? 'bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.75)]'
              : spotter.left
                ? 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.7)]'
                : 'bg-white/[0.04]'
          }`}
        />
        <div
          aria-hidden="true"
          data-testid="hud-spotter-right-bar"
          className={`pointer-events-none hidden lg:block absolute -right-2.5 top-2 bottom-2 w-1.5 rounded-full transition-colors ${
            spotter.threeWide
              ? 'bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.75)]'
              : spotter.right
                ? 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.7)]'
                : 'bg-white/[0.04]'
          }`}
        />
        <section
          className={`flex flex-col justify-between rounded-xl border bg-[#101520] p-6 transition-colors ${
            hudMinimal ? 'lg:col-span-12' : 'lg:col-span-8'
          } ${
            deltaGlow.kind === 'faster'
              ? 'border-emerald-500/40'
              : deltaGlow.kind === 'slower'
                ? 'border-rose-500/40'
                : 'border-white/[0.06]'
          }`}
        >
          {/* 12-LED GT3 / Hypercar Shift Lights Bar */}
          <div
            className="mb-3 flex items-center gap-1.5"
            aria-label="Shift lights"
            data-testid="hud-shift-lights"
          >
            {shiftLights.leds.map((led) => {
              const litClass =
                shiftLights.isShiftFlash
                  ? 'bg-cyan-300 shadow-[0_0_10px_rgba(103,232,249,0.9)] animate-pulse'
                  : led.zone === 'green'
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                    : led.zone === 'amber'
                      ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]'
                      : led.zone === 'red'
                        ? 'bg-rose-500 shadow-[0_0_9px_rgba(244,63,94,0.85)]'
                        : 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.9)]';
              return (
                <div
                  key={led.index}
                  className={`h-2.5 flex-1 rounded-sm transition-colors duration-75 ${
                    led.lit ? litClass : 'bg-white/[0.07]'
                  }`}
                />
              );
            })}
          </div>

          {/* 0.2s Peripheral Delta Bar */}
          <div className="mb-5" aria-label="Peripheral delta indicator" data-testid="hud-delta-bar">
            <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/25" />
              {deltaGlow.kind === 'faster' && (
                <div
                  className="absolute right-1/2 top-0 bottom-0 rounded-l-full bg-emerald-400 transition-all duration-100"
                  style={{ width: `${deltaGlow.barPct}%` }}
                />
              )}
              {deltaGlow.kind === 'slower' && (
                <div
                  className="absolute left-1/2 top-0 bottom-0 rounded-r-full bg-rose-400 transition-all duration-100"
                  style={{ width: `${deltaGlow.barPct}%` }}
                />
              )}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-400">
              <span>Faster</span>
              <span>Target</span>
              <span>Slower</span>
            </div>
          </div>

          <div className="grid grid-cols-3 items-baseline gap-4 border-b border-white/[0.06] pb-5 font-mono tabular-nums">
            <div>
              <div className="font-sans text-xs font-medium text-slate-400">Delta to Ref</div>
              <div
                className={`mt-1.5 text-4xl font-bold tracking-tight sm:text-5xl ${
                  frame.deltaSec <= 0 ? 'text-emerald-400' : 'text-amber-400'
                }`}
                data-testid="live-delta"
              >
                {formatDelta(frame.deltaSec)}
              </div>
            </div>

            <div className="text-center">
              <div className="font-sans text-xs font-medium text-slate-400">Speed</div>
              <div
                className="mt-1.5 text-4xl font-bold tracking-tight text-slate-100 sm:text-5xl"
                data-testid="live-speed"
              >
                {Math.round(frame.speedKmh)}
                <span className="ml-1 text-sm font-normal text-slate-500">km/h</span>
              </div>
            </div>

            <div className="text-right">
              <div className="font-sans text-xs font-medium text-slate-400">Gear</div>
              <div
                className="mt-1.5 text-4xl font-bold tracking-tight text-cyan-400 sm:text-5xl"
                data-testid="live-gear"
              >
                {frame.gear === 0 ? 'N' : frame.gear}
              </div>
            </div>
          </div>

          {/* RPM Bar */}
          <div className="mt-5">
            <div className="mb-1.5 flex justify-between text-xs text-slate-400">
              <span>Engine RPM</span>
              <span className="font-mono tabular-nums">
                {frame.rpm} / {frame.maxRpm}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className={`h-full transition-all duration-75 ${
                  rpmPct > 92 ? 'bg-rose-500' : rpmPct > 82 ? 'bg-amber-400' : 'bg-cyan-400'
                }`}
                style={{ width: `${rpmPct}%` }}
              />
            </div>
          </div>

          {/* Compact Live Trail-Brake / Throttle Bars in Overlay Mode */}
          {hudMinimal && (
            <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/[0.06] pt-4 font-mono text-xs tabular-nums">
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-400">Brake</span>
                  <span className="text-rose-400">{Math.round(frame.brake * 100)}%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full rounded-full bg-rose-500 transition-all duration-75" style={{ width: `${Math.round(frame.brake * 100)}%` }} />
                </div>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-400">Throttle</span>
                  <span className="text-emerald-400">{Math.round(frame.throttle * 100)}%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full rounded-full bg-emerald-500 transition-all duration-75" style={{ width: `${Math.round(frame.throttle * 100)}%` }} />
                </div>
              </div>
            </div>
          )}

          {/* Pedal Trace — flat surface, no inner border box */}
          {!hudMinimal && (
          <div className="mt-6" data-testid="live-pedal-ribbon">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                <span className="font-medium text-slate-200">Pedal Trace vs Ref</span>
                <span className="font-mono text-emerald-400 tabular-nums">
                  Thr {Math.round(frame.throttle * 100)}%
                </span>
                <span className="font-mono text-rose-400 tabular-nums">
                  Brk {Math.round(frame.brake * 100)}%
                </span>
              </div>
              <span
                className={`font-mono text-[11px] ${
                  pedalPaths.hasOverlapNow ? 'font-semibold text-amber-400' : 'text-slate-500'
                }`}
              >
                {pedalPaths.hasOverlapNow
                  ? 'Pedal Overlap'
                  : frame.absActive
                    ? 'ABS Active'
                    : frame.tcActive
                      ? 'TC Active'
                      : 'Clean Trace'}
              </span>
            </div>
            <div className="rounded-lg bg-[#0A0E16] p-2">
              <svg
                viewBox={`0 0 ${pedalPaths.w} ${pedalPaths.h}`}
                preserveAspectRatio="none"
                className="h-24 w-full"
                aria-label="Live throttle and brake comparison against pro reference"
              >
                <line
                  x1="0"
                  y1={pedalPaths.h / 2}
                  x2={pedalPaths.w}
                  y2={pedalPaths.h / 2}
                  stroke="#1B2230"
                  strokeDasharray="4 4"
                />
                {pedalPaths.refThrPath && (
                  <path
                    d={pedalPaths.refThrPath}
                    fill="none"
                    stroke="#34D399"
                    strokeOpacity="0.35"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                )}
                {pedalPaths.refBrkPath && (
                  <path
                    d={pedalPaths.refBrkPath}
                    fill="none"
                    stroke="#F59E0B"
                    strokeOpacity="0.45"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                )}
                <path d={pedalPaths.thrPath} fill="none" stroke="#10B981" strokeWidth="2.25" />
                <path d={pedalPaths.brkPath} fill="none" stroke="#F43F5E" strokeWidth="2.25" />
              </svg>
            </div>
          </div>
          )}

          {/* 4-Corner Tire Temp Strip */}
          {!hudMinimal && (
          <div className="mt-5 grid grid-cols-4 divide-x divide-white/[0.06] border-t border-white/[0.06] pt-4 font-mono text-xs tabular-nums">
            {(['fl', 'fr', 'rl', 'rr'] as const).map((k, idx) => {
              const t = frame.tireTempC[k];
              const w = frame.tireWearPct[k];
              const tone =
                t < car.optimalTireTempRange[0] - 5
                  ? 'text-cyan-400'
                  : t > car.optimalTireTempRange[1] + 5
                    ? 'text-rose-400'
                    : 'text-emerald-400';
              return (
                <div key={k} className={idx > 0 ? 'pl-4' : ''}>
                  <div className="text-[11px] text-slate-500">{k.toUpperCase()}</div>
                  <div className={`mt-0.5 text-sm font-semibold ${tone}`}>{t.toFixed(0)}°C</div>
                  <div className="text-[11px] text-slate-500">Wear {w.toFixed(0)}%</div>
                </div>
              );
            })}
          </div>
          )}
        </section>

        {/* Right: Track Minimap + Live Engineer Voice Comms */}
        {!hudMinimal && (
        <aside className="flex flex-col justify-between gap-5 rounded-xl border border-white/[0.06] bg-[#101520] p-6 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
              <span className="font-display text-sm font-semibold text-slate-100">{track.name}</span>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {Math.round(frame.lapDistPct * track.lengthKm * 1000)}m
              </span>
            </div>
            <svg
              viewBox={track.svgViewBox}
              preserveAspectRatio="xMidYMid meet"
              className="mx-auto mt-4 h-[170px] w-full"
              aria-label={`${track.name} live track map`}
              data-testid="track-map-svg"
            >
              <path
                d={track.svgPath}
                fill="none"
                stroke="#1E293B"
                strokeWidth="14"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={track.svgPath}
                fill="none"
                stroke="#475569"
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <circle cx={carPoint.x} cy={carPoint.y} r="7" fill="#22D3EE" stroke="#ECFEFF" strokeWidth="2" />
            </svg>
          </div>

          <div className="border-t border-white/[0.06] pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-400" data-testid="live-voice-status-text">
                {liveVoiceStatus === 'listening'
                  ? liveVoicePhase === 'user_speaking'
                    ? 'Hearing you…'
                    : liveVoicePhase === 'thinking'
                      ? 'Engineer thinking…'
                      : 'Live Voice ON'
                  : liveVoiceStatus === 'speaking'
                    ? 'Engineer speaking'
                    : liveVoiceStatus === 'connecting'
                      ? 'Connecting…'
                      : 'Pit Radio'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleLiveVoice}
                  data-testid="live-voice-toggle"
                  className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    liveVoiceStatus === 'listening' || liveVoiceStatus === 'speaking'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/[0.12] bg-white/[0.05] text-slate-100 hover:bg-white/[0.1]'
                  }`}
                >
                  {liveVoiceStatus === 'listening' || liveVoiceStatus === 'speaking' ? (
                    <>
                      <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>End</span>
                    </>
                  ) : (
                    <>
                      <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Live Voice</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ voiceEnabled: !settings.voiceEnabled })}
                  aria-label={settings.voiceEnabled ? 'Mute voice radio' : 'Enable voice radio'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-cyan-300 transition-colors cursor-pointer"
                >
                  {settings.voiceEnabled ? (
                    <Volume2 className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <p className="mt-3 min-h-[44px] text-sm leading-relaxed text-slate-100" data-testid="pit-radio-feed">
              {latestCallout ? latestCallout.message : 'Radio quiet — engineer standing by.'}
            </p>

            <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
              <input
                type="text"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                placeholder="Ask engineer…"
                aria-label="Ask race engineer on pit radio"
                className="h-9 flex-1 rounded-lg border border-white/[0.08] bg-[#0A0E16] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!questionInput.trim() || isAskingEngineer}
                aria-label="Send pit radio message"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-500 px-3 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isAskingEngineer ? '…' : 'Send'}</span>
              </button>
            </form>
          </div>
        </aside>
        )}
      </div>

      {/* Collapsible Rig Hotkeys + Second-Monitor Overlay Controls */}
      <details
        data-testid="cockpit-hotkeys-bar"
        className="group border-t border-white/[0.06] pt-3 text-xs text-slate-500"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-medium text-slate-400 hover:text-slate-200 select-none [&::-webkit-details-marker]:hidden">
          <span>Controls · Shortcuts, Scale ({hudScale}%) &amp; Opacity ({hudOpacity}%)</span>
          <span className="group-open:hidden">Show</span>
          <span className="hidden group-open:inline">Hide</span>
        </summary>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px]">
            <span><kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-200">P</kbd> Coach</span>
            <span><kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-200">T</kbd> Telemetry</span>
            <span><kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-200">V</kbd> Voice</span>
            <span><kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-200">M</kbd> Mute</span>
            <span><kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-200">R</kbd> Pit</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px]" data-testid="hud-overlay-controls">
            <div className="flex items-center gap-1">
              <span className="text-slate-500">Scale</span>
              {(['90', '100', '105'] as const).map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleSetScale(val)}
                  className={`rounded px-1.5 py-0.5 font-mono cursor-pointer transition-colors ${
                    hudScale === val ? 'bg-white/[0.12] text-slate-100' : 'text-slate-500 hover:text-slate-200'
                  }`}
                >
                  {val}%
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-slate-500">Opacity</span>
              {(['65', '85', '100'] as const).map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleSetOpacity(val)}
                  className={`rounded px-1.5 py-0.5 font-mono cursor-pointer transition-colors ${
                    hudOpacity === val ? 'bg-white/[0.12] text-slate-100' : 'text-slate-500 hover:text-slate-200'
                  }`}
                >
                  {val}%
                </button>
              ))}
            </div>
          </div>
        </div>
      </details>

      <CompanionHudModal
        isOpen={companionOpen}
        onClose={() => setCompanionOpen(false)}
        trackId={track.id}
        carId={car.id}
        trackName={track.name}
        carName={car.name}
      />
    </div>
  );
}
