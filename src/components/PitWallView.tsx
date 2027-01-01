import { useState, useRef, useMemo } from 'react';
import {
  AlertTriangle,
  Calculator,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
  Play,
  ShieldAlert,
  Swords,
  Target,
  SlidersHorizontal,
  MessageSquarePlus,
  Maximize2,
  Radar,
  Fuel,
  Check,
  Wrench,
  Radio,
  X,
} from 'lucide-react';
import type {
  AutonomyActionLog,
  CarProfile,
  CarSetup,
  CoachCallout,
  CoachFocusMode,
  CoachSettings,
  CornerDefinition,
  DriverProfile,
  DriverSkillMetrics,
  ElectronicsSuggestion,
  PitMfdSyncStatus,
  PitRaceMode,
  PitStrategyPlan,
  PitTireOverride,
  PitWallMapSize,
  RacecraftAdvice,
  RadioProtocol,
  SimConnectionStatus,
  SimSessionType,
  TelemetryFrame,
  TrackProfile,
} from '../types/telemetry';
import { formatCornerLabel, formatDelta } from '../engine/coachRules';
import {
  compactCalloutCornerName,
  getSimConnectionDiagnostic,
  isHighWorkloadTraffic,
} from '../engine/uxGuidance';
import { buildTodayGoal } from '../engine/coachingExperience';
import { calculateRaceFuelAndVe } from '../engine/fuelVeCalculator';
import { VOICE_PROFILE_DEFS } from '../engine/lmuKnowledge';
import type { SessionGridMode } from '../engine/lmuSinglePlayer';
import { formatSessionTypeLabel, type SessionPhaseOverride } from '../engine/sessionPhase';
import { describeTrackLocation } from '../engine/trackMapRadar';
import type { LiveVoiceStatus, LiveVoiceTurnPhase } from '../utils/liveVoiceClient';
import { playEarcon, stopAllRadioSpeech, unlockAudioPlayback } from '../utils/radioAudio';
import { PitWallTrackMap } from './PitWallTrackMap';
import { ProEndurancePanel } from './ProEndurancePanel';
import { computePitRejoinPrediction } from '../engine/proTelemetry';
import type { LivePedalTraceSample } from './CockpitHudView';
import type { ReadinessChecklistSummary } from '../engine/releaseUx';

interface PitWallViewProps {
  track: TrackProfile;
  car: CarProfile;
  setup: CarSetup;
  frame: TelemetryFrame;
  activeCorner: CornerDefinition | null;
  upcomingCorner: CornerDefinition;
  callouts: CoachCallout[];
  isLiveRunning: boolean;
  settings: CoachSettings;
  driverProfile: DriverProfile;
  electronicsSuggestions: ElectronicsSuggestion[];
  autonomyLog: AutonomyActionLog[];
  racecraftAdvice: RacecraftAdvice;
  pitStrategy: PitStrategyPlan;
  liveVoiceStatus: LiveVoiceStatus;
  liveVoicePhase?: LiveVoiceTurnPhase;
  liveVoiceError: string | null;
  externalStreamActive: boolean;
  simStatus?: SimConnectionStatus;
  onToggleLiveVoice: () => void;
  onToggleLive?: () => void;
  onToggleNewToGame: (isNew: boolean) => void;
  onApplyElectronicsSuggestion: (suggestion: ElectronicsSuggestion) => void;
  onUndoAutonomyAction: (action: AutonomyActionLog) => void;
  onUpdateSettings: (patch: Partial<CoachSettings>) => void;
  onAskEngineer: (question: string) => Promise<void>;
  onTranscribeAndAsk: (audioBase64: string, mimeType: string) => Promise<void>;
  onReplayCallout: (callout: CoachCallout) => void;
  isAskingEngineer: boolean;
  recentPedalTrace?: LivePedalTraceSample[];
  skillMetrics?: DriverSkillMetrics;
  onOpenSettings?: () => void;
  onOpenSimBridge?: () => void;
  onOpenCockpitHud?: () => void;
  onInspectDrillCorner?: () => void;
  onFinishStintReport?: () => void;
  sessionGridMode?: SessionGridMode;
  onChangeSessionGridMode?: (mode: SessionGridMode) => void;
  sessionType?: SimSessionType;
  sessionPhaseOverride?: SessionPhaseOverride;
  onChangeSessionPhaseOverride?: (mode: SessionPhaseOverride) => void;
  onDismissCrashAlert?: () => void;
  pitMfdSyncStatus?: PitMfdSyncStatus;
  onSyncPitMenuToLmu?: () => void;
  readiness?: ReadinessChecklistSummary;
  onOpenQuickStart?: () => void;
  onTestAudio?: () => void;
  pitCallConfirmed?: boolean;
  onConfirmPitCall?: () => void;
}

function getTireTempTone(
  tempC: number,
  optimalRange: [number, number]
): {
  text: string;
  label: string;
} {
  if (tempC < optimalRange[0] - 5) {
    return { text: 'text-cyan-400', label: 'Cold' };
  }
  if (tempC > optimalRange[1] + 5) {
    return { text: 'text-rose-400', label: 'Hot' };
  }
  return { text: 'text-emerald-400', label: 'Optimal' };
}

function getCompoundVisual(compound: 'Soft' | 'Medium' | 'Hard' | 'Wet'): {
  code: 'S' | 'M' | 'H' | 'W';
  stripe: string;
  tint: string;
  badge: string;
  text: string;
} {
  switch (compound) {
    case 'Soft':
      return {
        code: 'S',
        stripe: 'bg-rose-500',
        tint: 'bg-rose-500/12 border-rose-500/35',
        badge: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
        text: 'text-rose-300',
      };
    case 'Hard':
      return {
        code: 'H',
        stripe: 'bg-slate-200',
        tint: 'bg-slate-300/10 border-slate-400/35',
        badge: 'bg-slate-200/15 text-slate-200 border-slate-400/50',
        text: 'text-slate-200',
      };
    case 'Wet':
      return {
        code: 'W',
        stripe: 'bg-cyan-400',
        tint: 'bg-cyan-500/12 border-cyan-500/35',
        badge: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50',
        text: 'text-cyan-300',
      };
    case 'Medium':
    default:
      return {
        code: 'M',
        stripe: 'bg-amber-400',
        tint: 'bg-amber-500/12 border-amber-500/35',
        badge: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
        text: 'text-amber-300',
      };
  }
}

export function PitWallView({
  track,
  car,
  setup,
  frame,
  activeCorner,
  upcomingCorner,
  callouts,
  isLiveRunning,
  settings,
  driverProfile,
  electronicsSuggestions,
  autonomyLog,
  racecraftAdvice,
  pitStrategy,
  liveVoiceStatus,
  liveVoicePhase = 'idle',
  liveVoiceError,
  externalStreamActive,
  simStatus,
  onToggleLiveVoice,
  onToggleLive,
  onToggleNewToGame,
  onApplyElectronicsSuggestion,
  onUndoAutonomyAction,
  onUpdateSettings,
  onAskEngineer,
  onTranscribeAndAsk,
  onReplayCallout,
  isAskingEngineer,
  recentPedalTrace = [],
  skillMetrics,
  onOpenSettings,
  onOpenSimBridge,
  onOpenCockpitHud,
  onInspectDrillCorner,
  onFinishStintReport,
  sessionGridMode = 'grid',
  onChangeSessionGridMode,
  sessionType = 'unknown',
  onDismissCrashAlert,
  pitMfdSyncStatus,
  onSyncPitMenuToLmu,
  onTestAudio,
  pitCallConfirmed = false,
  onConfirmPitCall,
}: PitWallViewProps) {
  const [questionInput, setQuestionInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [opsTab, setOpsTab] = useState<'strategy' | 'spotter' | 'drills' | 'car'>('strategy');
  const [showAltPlans, setShowAltPlans] = useState(false);
  const [radioOpen, setRadioOpen] = useState(true);
  const [opsExpandedInStandby, setOpsExpandedInStandby] = useState(false);
  const [goalVariant, setGoalVariant] = useState(0);
  const [pitConfigOpen, setPitConfigOpen] = useState(false);
  const simDiagnostic = getSimConnectionDiagnostic(simStatus, externalStreamActive, isLiveRunning);
  const isOpsExpanded = externalStreamActive || isLiveRunning || opsExpandedInStandby;
  const todayGoal = buildTodayGoal({
    profile: driverProfile,
    skillMetrics,
    frame,
    goalVariant,
  });
  const [mapSize, setMapSize] = useState<PitWallMapSize>(() => {
    if (typeof window === 'undefined') return 'standard';
    try {
      const saved = window.localStorage.getItem('apexEngineer.pitWallMapSize.v1');
      if (saved === 'compact' || saved === 'standard' || saved === 'large' || saved === 'full') {
        return saved;
      }
    } catch {
      // Ignore storage failures
    }
    return 'standard';
  });
  const [selectedCarId, setSelectedCarId] = useState<string>('player');
  const [radarShowAll, setRadarShowAll] = useState<boolean>(false);
  const [fuelCalcOpen, setFuelCalcOpen] = useState<boolean>(false);
  const [calcFormat, setCalcFormat] = useState<'minutes' | 'laps'>('minutes');
  const [calcMinutes, setCalcMinutes] = useState<number>(20);
  const [calcLaps, setCalcLaps] = useState<number>(11);
  const [calcLiftCoastPct, setCalcLiftCoastPct] = useState<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const fuelVeCalc = useMemo(
    () =>
      calculateRaceFuelAndVe({
        car,
        track,
        format: calcFormat,
        raceDurationMinutes: calcMinutes,
        raceLaps: calcLaps,
        observedFuelPerLapLiters: driverProfile.habits.observedFuelPerLapLiters,
        liftAndCoastPct: calcLiftCoastPct,
      }),
    [car, track, calcFormat, calcMinutes, calcLaps, driverProfile.habits.observedFuelPerLapLiters, calcLiftCoastPct]
  );

  const handleChangeMapSize = (nextSize: PitWallMapSize) => {
    setMapSize(nextSize);
    try {
      window.localStorage.setItem('apexEngineer.pitWallMapSize.v1', nextSize);
    } catch {
      // Ignore storage failures
    }
  };

  const isWideMap = mapSize === 'large' || mapSize === 'full';
  const rpmPct = Math.min(100, Math.round((frame.rpm / Math.max(1, frame.maxRpm)) * 100));
  const steerDeg = Math.round((frame.steeringRad * 180) / Math.PI);

  const pedalRibbon = useMemo(() => {
    const samples: LivePedalTraceSample[] =
      recentPedalTrace.length >= 2
        ? recentPedalTrace
        : Array.from({ length: 16 }, () => ({
            throttle: frame.throttle,
            brake: frame.brake,
            refThrottle: frame.throttle,
            refBrake: frame.brake,
          }));
    const w = 280;
    const h = 56;
    const stepX = w / Math.max(1, samples.length - 1);
    const buildPath = (getter: (s: LivePedalTraceSample) => number) =>
      samples
        .map((s, i) => {
          const x = i * stepX;
          const y = h - 5 - Math.min(1, Math.max(0, getter(s))) * (h - 10);
          return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ');
    const hasRef = samples.some(
      (s) => typeof s.refThrottle === 'number' || typeof s.refBrake === 'number'
    );
    const hasOverlapNow = frame.throttle > 0.12 && frame.brake > 0.12;
    const recentOverlapCount = samples.filter((s) => s.throttle > 0.12 && s.brake > 0.12).length;
    const recentOverlapPct = Math.round((recentOverlapCount / samples.length) * 100);
    return {
      thrPath: buildPath((s) => s.throttle),
      brkPath: buildPath((s) => s.brake),
      refThrPath: hasRef ? buildPath((s) => s.refThrottle ?? 0) : '',
      refBrkPath: hasRef ? buildPath((s) => s.refBrake ?? 0) : '',
      hasOverlapNow,
      recentOverlapPct,
      w,
      h,
    };
  }, [recentPedalTrace, frame.throttle, frame.brake]);

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = questionInput.trim();
    if (!trimmed || isAskingEngineer) return;
    setQuestionInput('');
    await onAskEngineer(trimmed);
  };

  const handleToggleMic = async () => {
    unlockAudioPlayback();
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    stopAllRadioSpeech();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 128) return;
        const buffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
        }
        const base64 = btoa(binary);
        await onTranscribeAndAsk(base64, blob.type || 'audio/webm');
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setIsRecording(false);
    }
  };

  const tireCorners: Array<{ key: 'fl' | 'fr' | 'rl' | 'rr'; label: string }> = [
    { key: 'fl', label: 'FL' },
    { key: 'fr', label: 'FR' },
    { key: 'rl', label: 'RL' },
    { key: 'rr', label: 'RR' },
  ];

  const isInGarageNow = Boolean(
    (simStatus?.gameRunning || externalStreamActive) &&
      (simStatus?.connectionState === 'in_pit' || (externalStreamActive && frame.inPitOrGarage))
  );

  const currentVoiceMode: RadioProtocol = settings.radioProtocol ?? 'coaching_detail';
  const nextVoiceOrder: Record<RadioProtocol, RadioProtocol> = {
    pro_terse: 'endurance_calm',
    endurance_calm: 'coaching_detail',
    coaching_detail: 'pro_terse',
  };
  const nextVoiceMode = nextVoiceOrder[currentVoiceMode];

  const spotterAlertTone =
    racecraftAdvice.posture === 'hold_line_car_alongside' || racecraftAdvice.posture === 'three_wide'
      ? 'text-rose-400'
      : racecraftAdvice.posture === 'defend_inside' || racecraftAdvice.posture === 'blue_flag_yield'
        ? 'text-amber-300'
        : racecraftAdvice.posture === 'attack_opportunity'
          ? 'text-emerald-400'
          : 'text-slate-400';

  const trafficQuietActive = useMemo(
    () => isHighWorkloadTraffic(frame, track, car, upcomingCorner),
    [frame, track, car, upcomingCorner]
  );

  const rejoinPred = useMemo(
    () =>
      computePitRejoinPrediction(
        frame,
        frame.opponents ?? [],
        track,
        pitStrategy.pitLaneLossTotalSec || 32
      ),
    [frame, track, pitStrategy.pitLaneLossTotalSec]
  );

  const isPitWindowUrgent =
    pitStrategy.crashAlertActive ||
    pitStrategy.lapsOfFuelLeft <= 2.5 ||
    (pitStrategy.pitNeededThisRace &&
      frame.lapNumber >= pitStrategy.pitWindowStartLap &&
      frame.lapNumber <= pitStrategy.pitWindowEndLap);

  const isRadioVisible =
    radioOpen ||
    liveVoiceStatus === 'listening' ||
    liveVoiceStatus === 'speaking' ||
    liveVoiceStatus === 'connecting';

  const latestCallout = callouts[0] ?? null;

  return (
    <div data-testid="pitwall-main-grid" className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* PRIMARY WORKBENCH (full width when radio drawer is collapsed) */}
      <div className={`flex min-w-0 flex-col gap-5 ${isRadioVisible ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
        {/* 1. Spacious Hero Telemetry Strip */}
        <section
          data-testid="pitwall-vitals-card"
          className="rounded-xl border border-white/[0.06] bg-[#0F141E] p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  data-testid="pitwall-track-status"
                  className={`font-mono font-semibold ${
                    isInGarageNow
                      ? 'text-amber-300'
                      : !externalStreamActive && !isLiveRunning
                        ? simStatus?.gameRunning
                          ? 'text-amber-300'
                          : 'text-slate-400'
                        : frame.flagState === 'yellow'
                          ? 'text-amber-400'
                          : frame.flagState === 'blue'
                            ? 'text-cyan-300'
                            : 'text-emerald-400'
                  }`}
                >
                  {isInGarageNow
                    ? 'Pit Lane'
                    : !externalStreamActive && !isLiveRunning
                      ? simDiagnostic.mode === 'lmu_waiting_plugin'
                        ? 'Plugin Check'
                        : simStatus?.gameRunning
                          ? 'Waiting in Menus'
                          : 'Standby'
                      : frame.flagState === 'yellow'
                        ? 'Yellow Flag'
                        : frame.flagState === 'blue'
                          ? 'Blue Flag'
                          : 'Green Track'}
                </span>
                {simDiagnostic.isSampleData && (
                  <>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span
                      data-testid="pitwall-data-mode-badge"
                      className={`font-medium ${
                        simDiagnostic.mode === 'demo'
                          ? 'text-cyan-300'
                          : simDiagnostic.mode === 'lmu_waiting_plugin'
                            ? 'text-amber-300'
                            : 'text-slate-400'
                      }`}
                    >
                      {simDiagnostic.badge}
                    </span>
                  </>
                )}
                {formatSessionTypeLabel(sessionType) && (
                  <>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span
                      data-testid="pitwall-session-phase"
                      className={`font-medium ${
                        sessionType === 'race'
                          ? 'text-emerald-400'
                          : sessionType === 'qualifying'
                            ? 'text-amber-300'
                            : 'text-cyan-300'
                      }`}
                    >
                      {formatSessionTypeLabel(sessionType)}
                    </span>
                  </>
                )}
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className={`font-medium ${spotterAlertTone}`}>{racecraftAdvice.headline}</span>
              </div>

              <h1
                className="mt-1 font-display text-xl sm:text-2xl font-bold leading-tight tracking-tight text-slate-100 sm:truncate"
                data-testid="pitwall-session-heading"
              >
                {isInGarageNow
                  ? 'In Garage / Pit Stall'
                  : !externalStreamActive && !isLiveRunning
                    ? simStatus?.gameRunning && simStatus.connectionState === 'menus'
                      ? `${simStatus.gameName ?? 'Simulator'} in Menus`
                      : 'Ready for Your Next Stint'
                    : activeCorner
                      ? formatCornerLabel(activeCorner, 'en')
                      : `Approaching ${formatCornerLabel(upcomingCorner, 'en')}`}
              </h1>

              {(isInGarageNow || externalStreamActive || isLiveRunning) && (
                <p className="mt-1 text-xs sm:text-[13px] text-slate-400">
                  {isInGarageNow
                    ? `Pit stall (${Math.round(frame.speedKmh)} km/h) — roll out onto track for live turn-by-turn coaching.`
                    : activeCorner
                      ? activeCorner.coachingCue
                      : upcomingCorner.coachingCue}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!externalStreamActive && !isLiveRunning && onOpenSimBridge && (
                <button
                  type="button"
                  onClick={onOpenSimBridge}
                  data-testid="pitwall-hero-connect-btn"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-slate-200 hover:border-white/[0.2] hover:bg-white/[0.07] cursor-pointer whitespace-nowrap transition-colors"
                >
                  <span>Connect Sim</span>
                </button>
              )}
              {onOpenCockpitHud && (externalStreamActive || isLiveRunning) && (
                <button
                  type="button"
                  onClick={onOpenCockpitHud}
                  data-testid="pitwall-less-btn"
                  title="Switch to distraction-free Cockpit HUD"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium text-slate-200 hover:border-white/[0.18] hover:bg-white/[0.06] cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>Drive HUD</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setRadioOpen((v) => !v)}
                aria-expanded={isRadioVisible}
                data-testid="toggle-pit-radio-btn"
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  isRadioVisible
                    ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                    : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:border-white/[0.18] hover:text-white'
                }`}
              >
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isRadioVisible ? 'Hide Radio' : 'Pit Radio'}</span>
              </button>
            </div>
          </div>

          {simDiagnostic.mode === 'lmu_waiting_plugin' && simDiagnostic.fixSteps && (
            <div
              role="status"
              data-testid="pitwall-lmu-diagnostic-card"
              className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-amber-200">
                <span>{simDiagnostic.title}</span>
                {onOpenSimBridge && (
                  <button
                    type="button"
                    onClick={onOpenSimBridge}
                    className="text-amber-300 underline hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Open Connection Guide →
                  </button>
                )}
              </div>
              <ol className="mt-1.5 list-decimal space-y-0.5 pl-4 text-amber-100/90">
                {simDiagnostic.fixSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
          )}

          {frame.hazardAhead && (
            <div
              role="alert"
              data-testid="hazard-banner"
              className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
            >
              <div className="flex min-w-0 items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <span className="truncate">
                  Incident ({Math.round(frame.hazardDistanceM)}m): {frame.hazardDescription || 'Slow traffic ahead'}
                </span>
              </div>
              <span className="font-mono text-[11px] font-semibold uppercase text-amber-300 whitespace-nowrap">
                Yellow
              </span>
            </div>
          )}

          {/* 4-Metric Focal Telemetry Bar */}
          <div
            className={`mt-4 grid grid-cols-2 gap-4 border-t border-white/[0.07] pt-4 sm:grid-cols-4 sm:gap-0 sm:divide-x sm:divide-white/[0.07] font-mono tabular-nums ${
              simDiagnostic.mode === 'standby' ? 'opacity-80' : ''
            }`}
          >
            <div className="sm:pr-4">
              <div className="font-sans text-xs font-medium text-slate-400">Lap</div>
              <div className="mt-1 text-2xl sm:text-[26px] font-bold leading-none text-slate-100" data-testid="live-lap-number">
                {frame.lapNumber}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {Math.round(frame.lapDistPct * 100)}% circuit
              </div>
            </div>

            <div className="sm:px-4">
              <div className="font-sans text-xs font-medium text-slate-400">Delta vs Ref</div>
              <div
                className={`mt-1 text-2xl sm:text-[26px] font-bold leading-none ${
                  frame.deltaSec <= 0 ? 'text-emerald-400' : 'text-amber-400'
                }`}
                data-testid="live-delta"
              >
                {formatDelta(frame.deltaSec)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {steerDeg > 0 ? `+${steerDeg}°` : `${steerDeg}°`} · {frame.latG.toFixed(1)}G
              </div>
            </div>

            <div className="sm:px-4">
              <div className="font-sans text-xs font-medium text-slate-400">Speed · Gear</div>
              <div className="mt-1 flex items-baseline gap-2 leading-none">
                <span className="text-2xl sm:text-[26px] font-bold text-slate-100" data-testid="live-speed">
                  {Math.round(frame.speedKmh)}
                </span>
                <span className="text-xs text-slate-500">km/h</span>
                <span className="text-2xl sm:text-[26px] font-bold text-cyan-400" data-testid="live-gear">
                  {frame.gear === 0 ? 'N' : `G${frame.gear}`}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className={`h-full transition-all duration-75 ${
                    rpmPct > 92 ? 'bg-rose-500' : rpmPct > 80 ? 'bg-amber-400' : 'bg-cyan-400'
                  }`}
                  style={{ width: `${rpmPct}%` }}
                />
              </div>
            </div>

            <div className="sm:pl-4">
              <div className="font-sans text-xs font-medium text-slate-400">
                {car.carClass === 'Hypercar' && typeof frame.virtualEnergyPct === 'number'
                  ? 'Fuel · VE · Box'
                  : 'Fuel · Box'}
              </div>
              <div className="mt-1 flex items-baseline gap-2 leading-none">
                <span className="text-2xl sm:text-[26px] font-bold text-slate-100">
                  {frame.fuelLiters.toFixed(1)}L
                </span>
                {car.carClass === 'Hypercar' && typeof frame.virtualEnergyPct === 'number' && (
                  <span
                    data-testid="live-ve-pct"
                    className={`text-sm font-semibold ${
                      frame.virtualEnergyPct <= 15 ? 'text-rose-400' : 'text-cyan-300'
                    }`}
                  >
                    {Math.round(frame.virtualEnergyPct)}%
                  </span>
                )}
              </div>
              <div
                data-testid="live-box-kpi"
                className={`mt-1 text-[11px] font-semibold ${
                  pitStrategy.crashAlertActive
                    ? 'text-rose-400'
                    : isPitWindowUrgent
                      ? 'text-amber-300'
                      : pitStrategy.pitNeededThisRace
                        ? 'text-slate-400'
                        : 'text-emerald-400'
                }`}
              >
                {pitStrategy.crashAlertActive
                  ? 'BOX NOW · Repairs'
                  : pitStrategy.lapsOfFuelLeft <= 2.5
                    ? `Low Fuel · Box L${pitStrategy.recommendedPitLap}`
                    : isPitWindowUrgent
                      ? `Pit Window Open · L${pitStrategy.recommendedPitLap}`
                      : pitStrategy.pitNeededThisRace
                        ? `Plan Box L${pitStrategy.recommendedPitLap}`
                        : 'No Stop to Flag'}
              </div>
            </div>
          </div>

          {/* Pickup-and-play #1 Coaching Focus Strip */}
          {skillMetrics?.topLossDrills?.[0] ? (
            <div
              data-testid="pitwall-top-focus-bar"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-semibold text-cyan-300 shrink-0">#1 Focus</span>
                  <span className="font-medium text-slate-100 shrink-0">
                    T{skillMetrics.topLossDrills[0].cornerNumber} {skillMetrics.topLossDrills[0].cornerName}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-amber-400 tabular-nums shrink-0">
                    +{skillMetrics.topLossDrills[0].timeLostSec.toFixed(2)}s
                  </span>
                </div>
                <p className="mt-0.5 truncate text-slate-300">
                  {skillMetrics.topLossDrills[0].actionDrill}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {onInspectDrillCorner && (
                  <button
                    type="button"
                    onClick={onInspectDrillCorner}
                    className="font-medium text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    See Trace
                  </button>
                )}
                <button
                  type="button"
                  disabled={isAskingEngineer}
                  onClick={() =>
                    onAskEngineer(
                      `How do I gain time at Turn ${skillMetrics.topLossDrills[0].cornerNumber} ${skillMetrics.topLossDrills[0].cornerName}?`
                    )
                  }
                  className="font-medium text-cyan-300 hover:text-cyan-200 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  Ask Coach →
                </button>
              </div>
            </div>
          ) : !externalStreamActive && !isLiveRunning ? (
            <div
              data-testid="pitwall-standby-hint"
              className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-xs text-slate-400"
            >
              <span>
                New here? Tap <strong className="font-medium text-slate-200">Practice Demo</strong> above to hear your AI coach live, or connect your sim.
              </span>
              <button
                type="button"
                disabled={isAskingEngineer}
                onClick={() => onAskEngineer('Give me one quick tip for this track.')}
                className="font-medium text-cyan-300 hover:text-cyan-200 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                Ask for a track tip →
              </button>
            </div>
          ) : null}

          {/* Today's 1 Goal — calm low-load micro-mission with live progress */}
          <div
            data-testid="pitwall-today-goal"
            className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-2.5 text-xs"
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
              <span
                className={`shrink-0 font-semibold ${
                  todayGoal.completed ? 'text-emerald-400' : 'text-slate-300'
                }`}
              >
                Today&apos;s Goal
              </span>
              <span className="min-w-0 truncate text-slate-200">{todayGoal.title}</span>
              <div className="flex items-center gap-2 shrink-0">
                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className={`h-full transition-all duration-300 ${
                      todayGoal.completed ? 'bg-emerald-400' : 'bg-cyan-400'
                    }`}
                    style={{ width: `${todayGoal.progressPct}%` }}
                  />
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {todayGoal.progressLabel}
                </span>
              </div>
            </div>
            <button
              type="button"
              data-testid="next-today-goal-btn"
              onClick={() => setGoalVariant((v) => v + 1)}
              className="shrink-0 font-medium text-slate-400 hover:text-cyan-300 cursor-pointer whitespace-nowrap transition-colors"
            >
              Next goal
            </button>
          </div>
        </section>

        {/* 2. Interactive Track Map & Live Inputs / Tires */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <section
            data-testid="pitwall-trackmap-card"
            className={`overflow-hidden rounded-xl border border-white/[0.06] bg-[#101520] p-4 ${
              isWideMap ? 'xl:col-span-12' : 'xl:col-span-7'
            }`}
          >
            <PitWallTrackMap
              track={track}
              car={car}
              frame={frame}
              activeCorner={activeCorner}
              mapSize={mapSize}
              onChangeMapSize={handleChangeMapSize}
              selectedCarId={selectedCarId}
              onSelectCarId={setSelectedCarId}
              rejoinPct={pitStrategy.pitNeededThisRace ? rejoinPred.rejoinPct : null}
              dataMode={externalStreamActive ? 'live' : isLiveRunning ? 'demo' : 'standby'}
            />
          </section>

          <section
            data-testid="live-pedal-ribbon"
            className={`flex flex-col justify-between gap-4 rounded-xl border border-white/[0.06] bg-[#101520] p-4 ${
              isWideMap ? 'xl:col-span-12' : 'xl:col-span-5'
            }`}
          >
            {/* Pedal Bars + Ghost Waveform */}
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">
                  Pedal Trace vs Ref
                  {simDiagnostic.mode === 'standby' && (
                    <span className="text-[11px] font-normal text-slate-400"> · Preview</span>
                  )}
                </span>
                <span
                  className={`font-mono text-[11px] ${
                    pedalRibbon.hasOverlapNow || pedalRibbon.recentOverlapPct > 4
                      ? 'font-semibold text-amber-400'
                      : 'text-slate-400'
                  }`}
                >
                  {pedalRibbon.hasOverlapNow ? 'Overlap!' : `Overlap ${pedalRibbon.recentOverlapPct}%`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 font-mono text-xs tabular-nums">
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="text-slate-400">Throttle</span>
                    <span className="text-emerald-400 font-semibold">{Math.round(frame.throttle * 100)}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-75"
                      style={{ width: `${Math.round(frame.throttle * 100)}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="text-slate-400">
                      Brake{frame.absActive ? ' · ABS' : frame.frontWheelSlip > 0.16 ? ' · LOCK' : ''}
                    </span>
                    <span className="text-rose-400 font-semibold">{Math.round(frame.brake * 100)}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className="h-full bg-rose-500 transition-all duration-75"
                      style={{ width: `${Math.round(frame.brake * 100)}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg bg-[#0A0E16] p-2">
                <svg
                  viewBox={`0 0 ${pedalRibbon.w} ${pedalRibbon.h}`}
                  preserveAspectRatio="none"
                  className="h-12 w-full"
                  aria-label="Live throttle and brake waveform with pro reference ghost"
                >
                  <line
                    x1="0"
                    y1={pedalRibbon.h / 2}
                    x2={pedalRibbon.w}
                    y2={pedalRibbon.h / 2}
                    stroke="#1E293B"
                    strokeDasharray="3 3"
                  />
                  {pedalRibbon.refThrPath && (
                    <path
                      d={pedalRibbon.refThrPath}
                      fill="none"
                      stroke="#34D399"
                      strokeOpacity="0.35"
                      strokeWidth="1.4"
                      strokeDasharray="3 3"
                    />
                  )}
                  {pedalRibbon.refBrkPath && (
                    <path
                      d={pedalRibbon.refBrkPath}
                      fill="none"
                      stroke="#F59E0B"
                      strokeOpacity="0.45"
                      strokeWidth="1.4"
                      strokeDasharray="3 3"
                    />
                  )}
                  <path d={pedalRibbon.thrPath} fill="none" stroke="#10B981" strokeWidth="2" />
                  <path d={pedalRibbon.brkPath} fill="none" stroke="#F43F5E" strokeWidth="2" />
                </svg>
              </div>
            </div>

            {/* Clean 4-Corner Tire Summary */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-white/[0.07] pt-3">
              {tireCorners.map((tc) => {
                const temp = frame.tireTempC[tc.key];
                const psi = frame.tirePressurePsi[tc.key];
                const wear = frame.tireWearPct[tc.key];
                const tone = getTireTempTone(temp, car.optimalTireTempRange);
                const wearTone =
                  wear <= 65
                    ? 'text-rose-400 font-semibold'
                    : wear <= 74
                      ? 'text-amber-400 font-semibold'
                      : 'text-slate-400';
                return (
                  <div key={tc.key} className="flex items-baseline justify-between gap-2 font-mono tabular-nums min-w-0">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-slate-300">{tc.label}</span>{' '}
                      <span className={`ml-1 text-[11px] ${tone.text}`}>{tone.label}</span>
                      <div className="mt-0.5 whitespace-nowrap text-[11px] text-slate-500">
                        {psi.toFixed(1)} psi · <span className={wearTone}>{wear.toFixed(0)}%</span>
                      </div>
                    </div>
                    <span className={`shrink-0 text-base font-bold ${tone.text}`}>{temp.toFixed(0)}°C</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* 3. Engineer Workbench — collapsed to a clean 1-line bar in Standby (progressive disclosure) */}
        <section
          className="rounded-xl border border-white/[0.06] bg-[#101520] p-5"
          data-testid="driver-learning-strategy"
        >
          {!isOpsExpanded ? (
            <button
              type="button"
              onClick={() => setOpsExpandedInStandby(true)}
              aria-expanded={false}
              data-testid="pitwall-ops-expand-btn"
              className="flex w-full flex-wrap items-center justify-between gap-3 text-left text-xs cursor-pointer group"
            >
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <Fuel className="h-4 w-4 text-cyan-400 shrink-0" aria-hidden="true" />
                <span className="font-display text-sm font-semibold text-slate-100">
                  Race Strategy &amp; Tools
                </span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-slate-400">
                  Pit Strategy, Spotter, Drills &amp; Tire Data (auto-opens when driving)
                </span>
              </div>
              <span className="inline-flex items-center gap-1 font-medium text-cyan-300 group-hover:text-cyan-200 whitespace-nowrap shrink-0">
                <span>Show</span>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>
          ) : (
          <>
          {/* Workbench Header Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
            <div
              role="tablist"
              aria-label="Race strategy and tools"
              className="inline-flex flex-wrap rounded-lg bg-[#0A0E16] p-1 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={opsTab === 'strategy'}
                onClick={() => setOpsTab('strategy')}
                data-testid="pitwall-ops-tab-strategy"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  opsTab === 'strategy'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Fuel className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                <span>Pit Strategy</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={opsTab === 'spotter'}
                onClick={() => setOpsTab('spotter')}
                data-testid="pitwall-ops-tab-spotter"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  opsTab === 'spotter'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Radar className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                <span>Spotter &amp; Traffic</span>
                {(frame.opponents ?? []).length > 0 && (
                  <span className="rounded bg-white/[0.06] px-1.5 font-mono text-[11px] text-slate-300 tabular-nums">
                    {(frame.opponents ?? []).length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={opsTab === 'drills'}
                onClick={() => setOpsTab('drills')}
                data-testid="pitwall-ops-tab-drills"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  opsTab === 'drills'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Target className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                <span>Drills &amp; Electronics</span>
                {electronicsSuggestions.length > 0 && (
                  <span className="rounded bg-amber-500/20 px-1.5 font-mono text-[11px] text-amber-300 tabular-nums">
                    {electronicsSuggestions.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={opsTab === 'car'}
                onClick={() => setOpsTab('car')}
                data-testid="pitwall-ops-tab-car"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  opsTab === 'car'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Wrench className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                <span>Tire &amp; Car</span>
              </button>
            </div>
            {!externalStreamActive && !isLiveRunning && (
              <button
                type="button"
                onClick={() => setOpsExpandedInStandby(false)}
                aria-expanded={true}
                data-testid="pitwall-ops-collapse-btn"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-white/[0.05] hover:text-slate-200 cursor-pointer whitespace-nowrap"
              >
                <span>Hide</span>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="pt-4">
            {opsTab === 'strategy' && (() => {
              const currentVisual = getCompoundVisual(pitStrategy.currentCompound);
              const nextCompound = pitStrategy.tireAction === 'fuel_only'
                ? pitStrategy.currentCompound
                : pitStrategy.tireCompound;
              const nextVisual = getCompoundVisual(nextCompound);
              const activeOptionId =
                (settings.autoSelectPitTires ?? true) || (settings.pitTireOverride ?? 'auto') === 'auto'
                  ? 'plan_auto'
                  : pitStrategy.strategyOptions.find(
                      (o) => !o.autoSelectPitTires && o.pitTireOverride === settings.pitTireOverride
                    )?.id ?? 'plan_a';
              const planAutoOption = pitStrategy.strategyOptions.find((o) => o.id === 'plan_auto');
              const fixedPlanOptions = pitStrategy.strategyOptions.filter((o) => o.id !== 'plan_auto');
              const preselectOn = settings.preselectPitTiresInLmu ?? false;
              const effectiveMfdMessage =
                preselectOn && (!pitMfdSyncStatus || pitMfdSyncStatus.state === 'idle')
                  ? simStatus?.gameRunning && simStatus.simId === 'lmu'
                    ? 'Armed — syncing Pit MFD (:6397) with active strategy...'
                    : 'Armed — waiting for live LMU session (:6397) to preselect pit tires & repairs.'
                  : pitMfdSyncStatus?.message ?? '';

              return (
                <div className="space-y-4">
                  {/* Decision Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        data-testid="pit-box-lap-badge"
                        className={`font-mono text-base font-bold tabular-nums whitespace-nowrap ${
                          pitStrategy.crashAlertActive
                            ? 'text-rose-400'
                            : pitStrategy.pitNeededThisRace
                              ? 'text-cyan-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {pitStrategy.crashAlertActive
                          ? 'BOX NOW · Repairs'
                          : pitStrategy.pitNeededThisRace
                            ? `Box Window L${pitStrategy.pitWindowStartLap}–${pitStrategy.pitWindowEndLap} (Target L${pitStrategy.recommendedPitLap})`
                            : `No Stop · Flag L${pitStrategy.raceLengthLaps}`}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span
                        data-testid="pit-detected-session"
                        className="text-xs font-medium text-slate-400"
                      >
                        {pitStrategy.detectedSessionType === 'unknown' && isLiveRunning
                          ? 'Practice Demo Stint'
                          : pitStrategy.sessionPhaseDetectedLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setFuelCalcOpen((v) => !v)}
                        aria-expanded={fuelCalcOpen}
                        data-testid="fuel-ve-calc-toggle"
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          fuelCalcOpen
                            ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                            : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:text-white'
                        }`}
                      >
                        <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Fuel &amp; VE Calc</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPitConfigOpen((v) => !v)}
                        aria-expanded={pitConfigOpen}
                        data-testid="pit-configure-toggle"
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          pitConfigOpen
                            ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                            : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:text-white'
                        }`}
                      >
                        <span>Configure</span>
                        {pitConfigOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Interactive Fuel & VE Calculator */}
                  {fuelCalcOpen && (
                    <div
                      data-testid="fuel-ve-calc-panel"
                      className="rounded-xl border border-cyan-500/30 bg-[#0B0F18] p-4 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-cyan-300">
                          Stint Fuel &amp; VE Calculator ({car.carClass} · {fuelVeCalc.tankCapacityLiters}L tank)
                        </span>
                        <div className="inline-flex rounded-md border border-white/[0.08] bg-white/[0.03] p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setCalcFormat('minutes')}
                            className={`rounded px-2.5 py-1 cursor-pointer ${
                              calcFormat === 'minutes' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400'
                            }`}
                          >
                            Timed (min)
                          </button>
                          <button
                            type="button"
                            onClick={() => setCalcFormat('laps')}
                            className={`rounded px-2.5 py-1 cursor-pointer ${
                              calcFormat === 'laps' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400'
                            }`}
                          >
                            Fixed Laps
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {calcFormat === 'minutes' ? (
                            <>
                              {[15, 20, 45, 60, 120].map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => setCalcMinutes(m)}
                                  className={`rounded border px-2 py-1 font-mono text-[11px] cursor-pointer ${
                                    calcMinutes === m
                                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                                      : 'border-white/[0.08] text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {m}m
                                </button>
                              ))}
                              <input
                                type="number"
                                min={5}
                                max={1440}
                                value={calcMinutes}
                                aria-label="Race duration in minutes"
                                onChange={(e) => setCalcMinutes(Math.max(5, Number(e.target.value) || 20))}
                                className="w-16 rounded border border-white/[0.1] bg-[#111622] px-2 py-1 font-mono text-xs text-slate-100"
                              />
                            </>
                          ) : (
                            <>
                              {[8, 11, 20, 35].map((l) => (
                                <button
                                  key={l}
                                  type="button"
                                  onClick={() => setCalcLaps(l)}
                                  className={`rounded border px-2 py-1 font-mono text-[11px] cursor-pointer ${
                                    calcLaps === l
                                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                                      : 'border-white/[0.08] text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {l}L
                                </button>
                              ))}
                              <input
                                type="number"
                                min={1}
                                max={400}
                                value={calcLaps}
                                aria-label="Race length in laps"
                                onChange={(e) => setCalcLaps(Math.max(1, Number(e.target.value) || 11))}
                                className="w-16 rounded border border-white/[0.1] bg-[#111622] px-2 py-1 font-mono text-xs text-slate-100"
                              />
                            </>
                          )}
                        </div>

                        <div className="flex flex-1 min-w-[180px] items-center gap-2">
                          <label htmlFor="fuel-calc-lico" className="text-[11px] text-slate-400 whitespace-nowrap">
                            Lift &amp; Coast ({calcLiftCoastPct}%)
                          </label>
                          <input
                            id="fuel-calc-lico"
                            type="range"
                            min={0}
                            max={15}
                            step={1}
                            value={calcLiftCoastPct}
                            onChange={(e) => setCalcLiftCoastPct(Number(e.target.value))}
                            className="h-1 flex-1 accent-cyan-400 cursor-pointer"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-3 font-mono text-xs tabular-nums sm:grid-cols-4">
                        <div>
                          <span className="block font-sans text-[11px] text-slate-400">Est. Distance</span>
                          <span className="font-semibold text-slate-100">
                            {fuelVeCalc.estimatedLaps} laps ({fuelVeCalc.effectiveFuelPerLapLiters}L/L)
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[11px] text-slate-400">Start Fuel</span>
                          <span className="font-semibold text-cyan-300">
                            {fuelVeCalc.recommendedStartFuelLiters.toFixed(1)} L
                            {fuelVeCalc.recommendedStartVePct !== null ? ' / 100% VE' : ''}
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[11px] text-slate-400">Required Stops</span>
                          <span className="font-semibold text-emerald-400">
                            {fuelVeCalc.pitStopsRequired}
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[11px] text-slate-400">Refuel / Stop</span>
                          <span className="font-semibold text-amber-300">
                            {fuelVeCalc.pitStopsRequired > 0
                              ? `+${fuelVeCalc.refuelPerStopLiters.toFixed(1)}L`
                              : '0 L'}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-400" data-testid="fuel-ve-calc-summary">
                        {fuelVeCalc.summaryLine}
                      </p>
                    </div>
                  )}

                  {((pitStrategy.trackWetnessPct ?? 0) >= 15 ||
                    (pitStrategy.weatherCall && pitStrategy.weatherCall !== 'dry')) && (
                    <div
                      data-testid="pit-weather-alert-box"
                      className={`rounded-lg border px-3.5 py-2 text-xs ${
                        pitStrategy.weatherCall === 'dry_crossover'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>
                          {pitStrategy.weatherCall === 'wet_crossover'
                            ? 'Weather Crossover · Box for 4x Wet'
                            : pitStrategy.weatherCall === 'dry_crossover'
                              ? 'Dry Crossover Window · Prep 4x Medium'
                              : 'Damp Surface Active'}
                        </span>
                        <span className="font-mono">Wetness {pitStrategy.trackWetnessPct ?? 0}%</span>
                      </div>
                    </div>
                  )}

                  {pitStrategy.crashAlertActive && (
                    <div
                      role="alert"
                      data-testid="pit-crash-alert-box"
                      className="flex items-start justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                    >
                      <div>
                        <div className="font-semibold text-rose-300">Crash / Damage Pit Call · Repairs ON</div>
                        <p className="mt-0.5 text-rose-200/90">{pitStrategy.crashReason}</p>
                      </div>
                      {onDismissCrashAlert && (
                        <button
                          type="button"
                          data-testid="dismiss-crash-pit-alert"
                          onClick={onDismissCrashAlert}
                          className="rounded border border-rose-400/40 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  )}

                  {/* 3-Column Fuel / Next Tires Readout + Proportional Stint Timeline */}
                  <div className="grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-3.5 sm:grid-cols-3 font-mono tabular-nums">
                    <div>
                      <div className="font-sans text-xs text-slate-400">
                        {pitStrategy.stintLimitingFactor === 'virtual_energy' ? 'Fuel / VE Left' : 'Fuel Left'}
                      </div>
                      <div className="mt-1 text-base font-semibold text-slate-100">
                        {pitStrategy.lapsOfFuelLeft.toFixed(1)} laps
                        {pitStrategy.lapsOfVeLeft !== undefined && (
                          <span className="ml-2 text-xs font-normal text-cyan-300">
                            · VE {pitStrategy.lapsOfVeLeft.toFixed(1)} laps
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="font-sans text-xs text-slate-400">Refuel Needed</div>
                      <div className="mt-1 text-base font-semibold text-slate-100">
                        {!pitStrategy.pitNeededThisRace && pitStrategy.fuelToAddLiters <= 0 ? (
                          <span className="text-emerald-400">None · No Stop</span>
                        ) : (
                          <>
                            {pitStrategy.fuelToAddLiters.toFixed(0)} L
                            {car.carClass === 'Hypercar' && (
                              <>
                                {' '}
                                <span className="ml-1 text-xs font-normal text-slate-400">+ 100% VE</span>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-xs text-slate-400">Next Pit Action</span>
                        {onConfirmPitCall && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!pitCallConfirmed) playEarcon('pit_confirm', 0.9);
                              onConfirmPitCall();
                            }}
                            data-testid="pitwall-pit-confirm-btn"
                            className={`inline-flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 font-sans text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              pitCallConfirmed
                                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                                : 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                            }`}
                          >
                            {pitCallConfirmed && <Check className="h-3 w-3" aria-hidden="true" />}
                            <span>{pitCallConfirmed ? 'Confirmed' : 'Copy Call'}</span>
                          </button>
                        )}
                      </div>
                      <div
                        className="mt-1 flex items-center gap-2 text-base font-semibold text-cyan-300"
                        data-testid="pit-tire-call-headline"
                      >
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] font-bold ${nextVisual.badge}`}
                        >
                          {nextVisual.code}
                        </span>
                        <span className="whitespace-nowrap">{pitStrategy.pitTireCallHeadline}</span>
                      </div>
                    </div>
                  </div>

                  {/* Proportional Compound Stint Bar */}
                  <div data-testid="f1m-stint-timeline" className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400">
                        Stint Plan ·{' '}
                        <span className="font-mono text-slate-200">
                          L{pitStrategy.currentLap}/{pitStrategy.raceLengthLaps}
                        </span>{' '}
                        · Now{' '}
                        <span className={currentVisual.text}>{pitStrategy.currentCompound}</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400" data-testid="pit-rejoin-forecast">
                        Flag ~{pitStrategy.estimatedWearAtFlagPct}% ·{' '}
                        {pitStrategy.estimatedCliffLap ? `Cliff ~L${pitStrategy.estimatedCliffLap}` : 'No Cliff'}
                      </span>
                    </div>

                    <div className="flex h-6 w-full items-stretch gap-1 overflow-hidden rounded-lg bg-[#0B0F18] p-1">
                      {pitStrategy.activeStints.map((stint) => {
                        const cmp = getCompoundVisual(stint.compound);
                        const spanLaps = Math.max(1, stint.endLap - stint.startLap + (stint.isCurrent ? 0 : 1));
                        return (
                          <div
                            key={stint.stintNumber}
                            style={{ flexGrow: spanLaps, flexBasis: 0 }}
                            className={`relative flex min-w-[80px] items-center justify-between overflow-hidden rounded border px-2.5 font-mono text-[11px] tabular-nums ${cmp.tint}`}
                          >
                            <div className={`absolute inset-x-0 top-0 h-[2px] ${cmp.stripe}`} />
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className={`font-bold ${cmp.text}`}>{cmp.code}</span>
                              <span className="truncate text-slate-200">
                                {stint.isPitStopBefore && stint.pitLap
                                  ? `Box L${stint.pitLap} · ${stint.actionLabel}`
                                  : `L${stint.startLap}–${stint.endLap}`}
                              </span>
                            </div>
                            <span className="ml-2 shrink-0 text-[11px] text-slate-400">
                              {stint.estimatedWearAtEndPct}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Strategy Plans: Plan Auto + Plan A / B / C */}
                  <div data-testid="f1m-strategy-options" className="space-y-2.5 border-t border-white/[0.07] pt-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-200">Strategy Plans</span>
                      <div className="flex items-center gap-2.5">
                        <span className="text-slate-400">
                          {activeOptionId === 'plan_auto' ? 'Dynamic AI active' : 'Manual plan selected'}
                        </span>
                        {activeOptionId === 'plan_auto' && fixedPlanOptions.length > 0 && (
                          <button
                            type="button"
                            data-testid="toggle-alt-plans"
                            onClick={() => setShowAltPlans((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] font-medium text-slate-300 hover:border-white/20 hover:text-white cursor-pointer transition-colors"
                          >
                            <span>{showAltPlans ? 'Hide Alt Plans' : 'Compare Alt Plans'}</span>
                            {showAltPlans ? (
                              <ChevronUp className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3 w-3" aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {planAutoOption && (() => {
                      const isAutoSelected = activeOptionId === 'plan_auto';
                      const autoNextCmp = getCompoundVisual(
                        planAutoOption.nextTireAction === 'fuel_only'
                          ? pitStrategy.currentCompound
                          : planAutoOption.nextCompound
                      );
                      const isEmergency = planAutoOption.tag === 'Emergency';
                      return (
                        <button
                          type="button"
                          data-testid="strategy-option-plan_auto"
                          aria-pressed={isAutoSelected}
                          onClick={() =>
                            onUpdateSettings({
                              autoSelectPitTires: true,
                              pitTireOverride: 'auto',
                            })
                          }
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            isAutoSelected
                              ? isEmergency
                                ? 'border-rose-500/50 bg-rose-500/10'
                                : 'border-cyan-400/50 bg-cyan-500/[0.08]'
                              : 'border-white/[0.07] bg-white/[0.02] hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`font-mono text-xs font-bold uppercase ${
                                  isAutoSelected
                                    ? isEmergency
                                      ? 'text-rose-300'
                                      : 'text-cyan-300'
                                    : 'text-slate-200'
                                }`}
                              >
                                {planAutoOption.code}
                              </span>
                              <span className="text-slate-400" aria-hidden="true">·</span>
                              <span className="truncate text-xs font-semibold text-slate-100">
                                {planAutoOption.name}
                              </span>
                            </div>
                            <span className="text-xs font-medium text-cyan-300 whitespace-nowrap">
                              {isAutoSelected ? 'Active' : 'Resume Auto'}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                            <span className="truncate">{planAutoOption.rationale}</span>
                            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums shrink-0">
                              <span className={`inline-flex h-4.5 w-4.5 items-center justify-center rounded border text-[11px] font-bold ${currentVisual.badge}`}>
                                {currentVisual.code}
                              </span>
                              <span className="text-slate-400">→</span>
                              {planAutoOption.pitRequired ? (
                                <>
                                  <span className={`inline-flex h-4.5 w-4.5 items-center justify-center rounded border text-[11px] font-bold ${autoNextCmp.badge}`}>
                                    {autoNextCmp.code}
                                  </span>
                                  <span className="text-slate-200">L{planAutoOption.pitLap}</span>
                                </>
                              ) : (
                                <span className="text-emerald-400">Flag</span>
                              )}
                              <span className="text-slate-400">·</span>
                              <span>{planAutoOption.projectedFinishWearPct}%</span>
                            </span>
                          </div>
                        </button>
                      );
                    })()}

                    {(activeOptionId !== 'plan_auto' || showAltPlans) && (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {fixedPlanOptions.map((opt) => {
                        const isSelected = activeOptionId === opt.id;
                        const optNextCmp = getCompoundVisual(
                          opt.nextTireAction === 'fuel_only'
                            ? pitStrategy.currentCompound
                            : opt.nextCompound
                        );
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`strategy-option-${opt.id}`}
                            aria-pressed={isSelected}
                            onClick={() =>
                              onUpdateSettings({
                                autoSelectPitTires: opt.autoSelectPitTires,
                                pitTireOverride: opt.pitTireOverride,
                              })
                            }
                            className={`flex flex-col justify-between rounded-xl border p-3 text-left transition-colors cursor-pointer min-w-0 ${
                              isSelected
                                ? 'border-cyan-400/50 bg-cyan-500/[0.08]'
                                : 'border-white/[0.07] bg-white/[0.02] hover:border-white/20'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`font-mono text-xs font-bold uppercase ${
                                    isSelected ? 'text-cyan-300' : 'text-slate-300'
                                  }`}
                                >
                                  {opt.code}
                                </span>
                                <span
                                  className={`font-mono text-[11px] tabular-nums ${
                                    isSelected
                                      ? 'text-cyan-300 font-semibold'
                                      : opt.tag === 'Emergency'
                                        ? 'text-rose-400'
                                        : opt.tag === 'Recommended'
                                          ? 'text-emerald-400'
                                          : 'text-slate-400'
                                  }`}
                                >
                                  {isSelected ? 'ACTIVE' : opt.stopLossSec === 0 ? '0s loss' : `-${opt.stopLossSec}s`}
                                </span>
                              </div>
                              <div className="mt-1 truncate text-xs font-medium text-slate-100">
                                {opt.name}
                              </div>
                            </div>

                            <div className="mt-2.5 flex items-center justify-between gap-1 font-mono text-[11px] tabular-nums text-slate-400">
                              <span className="inline-flex items-center gap-1">
                                <span className={`inline-flex h-4.5 w-4.5 items-center justify-center rounded border text-[11px] font-bold ${currentVisual.badge}`}>
                                  {currentVisual.code}
                                </span>
                                <span className="text-slate-400">→</span>
                                {opt.pitRequired ? (
                                  <>
                                    <span className={`inline-flex h-4.5 w-4.5 items-center justify-center rounded border text-[11px] font-bold ${optNextCmp.badge}`}>
                                      {optNextCmp.code}
                                    </span>
                                    <span className="text-slate-200">L{opt.pitLap}</span>
                                  </>
                                ) : (
                                  <span className="text-emerald-400">Flag</span>
                                )}
                              </span>
                              <span>{opt.projectedFinishWearPct}%</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    )}
                  </div>

                  {/* Rationale & LMU Pit MFD Controls */}
                  <div className="space-y-2 border-t border-white/[0.07] pt-3">
                    {!(
                      activeOptionId === 'plan_auto' &&
                      planAutoOption?.rationale?.trim() === pitStrategy.tireSelectionReason.trim()
                    ) && (
                      <p className="text-xs text-slate-400" data-testid="pit-tire-reason">
                        {pitStrategy.tireSelectionReason}
                      </p>
                    )}
                    {pitStrategy.learnedAdaptationNote && (
                      <p className="text-xs text-cyan-300/90" data-testid="pit-learned-adaptation">
                        {pitStrategy.learnedAdaptationNote}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        data-testid="auto-pit-tires-toggle"
                        onClick={() => {
                          const nextAuto = !(settings.autoSelectPitTires ?? true);
                          onUpdateSettings({
                            autoSelectPitTires: nextAuto,
                            ...(nextAuto ? { pitTireOverride: 'auto' } : {}),
                          });
                        }}
                        className={`rounded-lg px-3 py-1.5 font-mono text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          (settings.autoSelectPitTires ?? true)
                            ? 'bg-cyan-500/15 text-cyan-200'
                            : 'bg-white/[0.05] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Auto Strategy: {(settings.autoSelectPitTires ?? true) ? 'ON' : 'OFF'}
                      </button>

                      {(pitConfigOpen || preselectOn || (externalStreamActive && simStatus?.simId === 'lmu')) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-testid="lmu-preselect-tires-toggle"
                            onClick={() =>
                              onUpdateSettings({
                                preselectPitTiresInLmu: !preselectOn,
                              })
                            }
                            className={`rounded-lg px-3 py-1.5 font-mono text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              preselectOn
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.09] hover:text-cyan-200'
                            }`}
                          >
                            Preselect in LMU: {preselectOn ? 'ON' : 'OFF'}
                          </button>
                          {onSyncPitMenuToLmu && (
                            <button
                              type="button"
                              data-testid="sync-lmu-mfd-btn"
                              onClick={onSyncPitMenuToLmu}
                              className="rounded-lg bg-cyan-500/15 px-3 py-1.5 font-mono text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 cursor-pointer whitespace-nowrap"
                            >
                              Sync MFD
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {(preselectOn || (pitMfdSyncStatus && pitMfdSyncStatus.state !== 'idle')) &&
                      effectiveMfdMessage && (
                        <p
                          data-testid="lmu-mfd-sync-status"
                          className={`text-xs ${
                            pitMfdSyncStatus?.state === 'applied'
                              ? 'text-emerald-400'
                              : pitMfdSyncStatus?.state === 'error'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                          }`}
                        >
                          {effectiveMfdMessage}
                        </p>
                      )}

                    {pitConfigOpen && (
                      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#0B0F18] p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label="Pit race mode"
                            data-testid="pit-race-mode-select"
                            value={settings.pitRaceMode ?? 'auto'}
                            onChange={(e) =>
                              onUpdateSettings({ pitRaceMode: e.target.value as PitRaceMode })
                            }
                            className="h-8 flex-1 min-w-[180px] rounded-md border border-white/[0.1] bg-[#111622] px-2.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                          >
                            <option value="auto">Mode: Auto ({pitStrategy.raceModeLabel})</option>
                            <option value="short_online">Short Online / Beginner Race</option>
                            <option value="standard_online">Normal Online Race</option>
                            <option value="endurance">Endurance Stint (2h+)</option>
                            <option value="practice_quali">Practice / Qualifying</option>
                          </select>

                          {!(settings.autoSelectPitTires ?? true) && (
                            <select
                              aria-label="Manual pit tire choice"
                              data-testid="manual-pit-tire-select"
                              value={settings.pitTireOverride ?? 'auto'}
                              onChange={(e) =>
                                onUpdateSettings({ pitTireOverride: e.target.value as PitTireOverride })
                              }
                              className="h-8 rounded-md border border-white/[0.1] bg-[#111622] px-2.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                            >
                              <option value="auto">Use Recommended</option>
                              <option value="keep">Keep Tires (0s)</option>
                              <option value="fronts_medium">2x Fronts Medium (~7s)</option>
                              <option value="all_medium">4x Medium</option>
                              <option value="all_soft">4x Soft</option>
                              <option value="all_hard">4x Hard</option>
                              <option value="all_wet">4x Wet</option>
                            </select>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">{pitStrategy.engineerSummary}</p>
                        <p className="text-[11px] text-slate-500" data-testid="pit-control-mode-note">
                          {pitStrategy.controlModeNote}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {opsTab === 'spotter' && (
              <div data-testid="racecraft-radar-panel" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    data-testid="racecraft-verdict"
                    className={`flex flex-1 min-w-[260px] flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 ${
                      racecraftAdvice.posture === 'hold_line_car_alongside' ||
                      racecraftAdvice.posture === 'three_wide'
                        ? 'border border-rose-500/40 bg-rose-500/10'
                        : racecraftAdvice.posture === 'defend_inside' || racecraftAdvice.posture === 'blue_flag_yield'
                          ? 'border border-amber-500/40 bg-amber-500/10'
                          : racecraftAdvice.posture === 'attack_opportunity'
                            ? 'border border-emerald-500/40 bg-emerald-500/10'
                            : 'border border-white/[0.07] bg-[#0B0F18]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {racecraftAdvice.posture === 'attack_opportunity' ? (
                        <Swords className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <ShieldAlert className={`mt-0.5 h-4 w-4 shrink-0 ${spotterAlertTone}`} aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-100">{racecraftAdvice.headline}</div>
                        <p className="mt-0.5 text-xs text-slate-400">{racecraftAdvice.detail}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs font-medium shrink-0">
                      <span className={racecraftAdvice.safeToAttack ? 'text-emerald-400' : 'text-slate-400'}>
                        {racecraftAdvice.safeToAttack ? 'Pass OK' : 'Hold position'}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className={racecraftAdvice.safeToDefend ? 'text-slate-300' : 'text-rose-400'}>
                        {racecraftAdvice.safeToDefend ? 'Defend OK' : 'Give space'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onChangeSessionGridMode && (
                      <div
                        className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.025] p-0.5"
                        data-testid="session-grid-mode-toggle"
                      >
                        <button
                          type="button"
                          onClick={() => onChangeSessionGridMode('grid')}
                          data-testid="grid-mode-btn"
                          aria-pressed={(sessionGridMode ?? 'grid') === 'grid'}
                          className={`rounded px-2.5 py-1 font-mono text-xs font-medium cursor-pointer ${
                            (sessionGridMode ?? 'grid') === 'grid'
                              ? 'bg-white/[0.12] text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Grid
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeSessionGridMode('solo')}
                          data-testid="solo-mode-btn"
                          aria-pressed={sessionGridMode === 'solo'}
                          className={`rounded px-2.5 py-1 font-mono text-xs font-medium cursor-pointer ${
                            sessionGridMode === 'solo'
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Solo
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ racecraftAlertsEnabled: !(settings.racecraftAlertsEnabled ?? true) })
                      }
                      data-testid="racecraft-spotter-toggle"
                      className={`rounded-lg px-3 py-1.5 font-mono text-xs font-medium cursor-pointer ${
                        settings.racecraftAlertsEnabled ?? true
                          ? 'bg-cyan-500/15 text-cyan-300'
                          : 'bg-white/[0.05] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Spotter: {settings.racecraftAlertsEnabled ?? true ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                {(frame.opponents ?? []).length === 0 ? (
                  <div
                    data-testid="solo-radar-empty"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0B0F18] px-4 py-3 text-xs text-slate-400"
                  >
                    <span>Solo session — 0 traffic on track. Coaching remains active.</span>
                    {onChangeSessionGridMode && sessionGridMode === 'solo' && (
                      <button
                        type="button"
                        onClick={() => onChangeSessionGridMode('grid')}
                        className="rounded px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-white/[0.06] cursor-pointer"
                      >
                        Switch to Grid
                      </button>
                    )}
                  </div>
                ) : (
                  <div>
                    {(frame.opponents ?? []).length > 4 && (
                      <div className="mb-2 flex items-center justify-between text-xs">
                        <span className="text-slate-500">Click any car to focus on track map</span>
                        <div className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.025] p-0.5">
                          <button
                            type="button"
                            onClick={() => setRadarShowAll(false)}
                            data-testid="radar-scope-nearby"
                            className={`rounded px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                              !radarShowAll ? 'bg-white/[0.12] text-white' : 'text-slate-400'
                            }`}
                          >
                            Nearby (4)
                          </button>
                          <button
                            type="button"
                            onClick={() => setRadarShowAll(true)}
                            data-testid="radar-scope-all"
                            className={`rounded px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                              radarShowAll ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                            }`}
                          >
                            Field ({(frame.opponents ?? []).length})
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="max-h-[260px] overflow-y-auto overflow-x-auto rounded-xl border border-white/[0.07] bg-[#0B0F18]">
                      <table className="w-full text-left font-mono text-xs tabular-nums">
                        <thead className="sticky top-0 bg-[#111622]">
                          <tr className="border-b border-white/[0.07] font-sans text-xs font-medium text-slate-400">
                            <th className="px-3 py-2 font-medium">Car &amp; Driver</th>
                            <th className="px-3 py-2 font-medium">Sector</th>
                            <th className="px-3 py-2 font-medium text-right">Gap</th>
                            <th className="px-3 py-2 font-medium text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05]">
                          {[...(frame.opponents ?? [])]
                            .sort((a, b) => Math.abs(a.distanceMeters) - Math.abs(b.distanceMeters))
                            .slice(0, radarShowAll ? 48 : 6)
                            .map((opp) => {
                              const loc = describeTrackLocation(track, opp.lapDistPct, {
                                inPits: opp.inPits,
                                speedKmh: opp.speedKmh,
                                explicitSector: opp.sector,
                              });
                              const isAhead = opp.distanceMeters >= 0;
                              const statusText = opp.inPits
                                ? 'Pit Lane'
                                : opp.isAlongside
                                  ? `Alongside (${opp.lateralSide.toUpperCase()})`
                                  : opp.distanceMeters < 0 && opp.distanceMeters >= -48 && opp.closingSpeedKmh >= 5
                                    ? 'Closing'
                                    : opp.distanceMeters > 0 && opp.distanceMeters <= 46 && opp.closingSpeedKmh >= 4
                                      ? 'Attack'
                                      : isAhead
                                        ? 'Ahead'
                                        : 'Behind';
                              const statusTone = opp.inPits
                                ? 'text-amber-300'
                                : opp.isAlongside
                                  ? 'text-rose-400'
                                  : statusText === 'Closing'
                                    ? 'text-amber-400'
                                    : statusText === 'Attack'
                                      ? 'text-emerald-400'
                                      : 'text-slate-400';
                              const isSelected = selectedCarId === opp.id;
                              return (
                                <tr
                                  key={opp.id}
                                  onClick={() => setSelectedCarId(opp.id)}
                                  data-testid={`radar-row-${opp.id}`}
                                  className={`cursor-pointer transition-colors ${
                                    isSelected ? 'bg-cyan-500/12 text-slate-100' : 'text-slate-300 hover:bg-white/[0.03]'
                                  }`}
                                >
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    {opp.position !== undefined && (
                                      <span className="mr-2 text-slate-500">P{opp.position}</span>
                                    )}
                                    <span className="font-semibold text-slate-100">#{opp.carNumber}</span>
                                    <span className="ml-2 text-slate-400">{opp.driverName}</span>
                                  </td>
                                  <td className="px-3 py-2 text-slate-300 whitespace-nowrap">
                                    S{loc.sector} ·{' '}
                                    {loc.activeCornerNumber !== null
                                      ? `T${loc.activeCornerNumber}`
                                      : opp.inPits
                                        ? 'Pit'
                                        : `→T${loc.nextCornerNumber}`}
                                  </td>
                                  <td className="px-3 py-2 text-right whitespace-nowrap">
                                    {opp.distanceMeters >= 0 ? '+' : ''}
                                    {Math.round(opp.distanceMeters)}m{' '}
                                    <span className="text-slate-500">
                                      ({opp.gapSeconds >= 0 ? '+' : ''}
                                      {opp.gapSeconds.toFixed(1)}s)
                                    </span>
                                  </td>
                                  <td className={`px-3 py-2 text-right font-medium whitespace-nowrap ${statusTone}`}>
                                    {statusText}
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {opsTab === 'drills' && (
              <div className="space-y-4">
                {/* Autonomy + Experience Toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.025] p-0.5"
                    data-testid="autonomy-mode-toggle"
                  >
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ autonomyMode: 'advise' })}
                      data-testid="autonomy-advise-btn"
                      className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                        (settings.autonomyMode ?? 'advise') === 'advise'
                          ? 'bg-white/[0.12] text-white'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      Advise-Only
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ autonomyMode: 'hands_on' })}
                      data-testid="autonomy-hands-on-btn"
                      className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                        settings.autonomyMode === 'hands_on'
                          ? 'bg-emerald-400 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      Auto-Apply
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.025] p-0.5">
                    <button
                      type="button"
                      onClick={() => onToggleNewToGame(true)}
                      className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                        driverProfile.isNewToGame
                          ? 'bg-cyan-400 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      New to Sim
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleNewToGame(false)}
                      className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                        !driverProfile.isNewToGame
                          ? 'bg-cyan-400 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      Experienced
                    </button>
                  </div>
                </div>

                {settings.autonomyMode === 'hands_on' && (
                  <div
                    data-testid="autonomy-active-banner"
                    className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-300"
                  >
                    Auto-Apply ON · Tunes in-app TC / ABS / Brake Bias automatically.
                  </div>
                )}

                {/* Electronics Suggestions & Driver Habits */}
                <div className="border-t border-white/[0.07] pt-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">Electronics &amp; Learned Habits</span>
                    <span className="font-mono text-slate-400 tabular-nums">
                      Consistency {driverProfile.habits.brakingConsistencyPct}%
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{driverProfile.learnedWeaknesses[0]}</p>

                  {electronicsSuggestions.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-2.5">
                      {electronicsSuggestions.map((sug) => (
                        <div key={sug.id} className="flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-semibold text-amber-300">
                              {sug.title}: {sug.currentValue}
                              {sug.unit === '%' ? '%' : ''} → {sug.recommendedValue}
                              {sug.unit === '%' ? '%' : ''}
                            </div>
                            <div className="text-[11px] text-slate-400">{sug.reason}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onApplyElectronicsSuggestion(sug)}
                            className="rounded-lg bg-cyan-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {settings.autonomyMode === 'hands_on' ? 'Apply Now' : 'Apply'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {autonomyLog.length > 0 && (
                    <div data-testid="autonomy-audit-log" className="mt-2.5 space-y-1.5 border-t border-white/[0.06] pt-2.5">
                      {autonomyLog.slice(0, 3).map((entry) => {
                        const unit = entry.unit === '%' ? '%' : '';
                        return (
                          <div key={entry.id} className="flex items-center justify-between gap-2 text-xs">
                            <span
                              className={`font-mono ${
                                entry.reverted ? 'text-slate-500 line-through' : 'text-emerald-300'
                              }`}
                            >
                              {entry.title}: {entry.previousValue}
                              {unit} → {entry.appliedValue}
                              {unit}
                            </span>
                            {!entry.reverted && (
                              <button
                                type="button"
                                onClick={() => onUndoAutonomyAction(entry)}
                                data-testid="undo-autonomy-btn"
                                className="rounded bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-slate-200 hover:bg-amber-500/20 cursor-pointer"
                              >
                                Undo
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Top 3 Priority Time-Loss Drills */}
                {skillMetrics && skillMetrics.topLossDrills.length > 0 && (
                  <div className="border-t border-white/[0.07] pt-3" data-testid="priority-drills-list">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200">Top 3 Priority Corner Drills</span>
                      <div className="flex items-center gap-3">
                        {onFinishStintReport && (
                          <button
                            type="button"
                            onClick={onFinishStintReport}
                            className="text-xs font-medium text-emerald-400 hover:underline cursor-pointer"
                          >
                            Finish Stint → Report
                          </button>
                        )}
                        {onInspectDrillCorner && (
                          <button
                            type="button"
                            onClick={onInspectDrillCorner}
                            className="text-xs font-medium text-cyan-400 hover:underline cursor-pointer"
                          >
                            Inspect in Telemetry →
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="divide-y divide-white/[0.06]">
                      {skillMetrics.topLossDrills.map((drill) => (
                        <div key={drill.cornerId} className="flex items-start justify-between gap-3 py-2 text-xs">
                          <div className="min-w-0 flex-1">
                            <span className="font-mono font-semibold text-slate-100">
                              T{drill.cornerNumber} {drill.cornerName}
                            </span>
                            <span className="mx-2 text-[11px] font-medium text-cyan-400">{drill.phase}</span>
                            <span className="text-slate-300">{drill.actionDrill}</span>
                          </div>
                          <span className="font-mono font-semibold tabular-nums text-amber-400 whitespace-nowrap">
                            +{drill.timeLostSec.toFixed(2)}s
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {opsTab === 'car' && (
              <ProEndurancePanel
                frame={frame}
                track={track}
                opponents={frame.opponents ?? []}
                pitStrategy={pitStrategy}
                wetnessSamples={[frame]}
              />
            )}
          </div>
          </>
          )}
        </section>
      </div>

      {/* Quiet 1-line latest radio cue when drawer is collapsed */}
      {!isRadioVisible && latestCallout && (
        <div className="lg:col-span-12 -mt-2 flex items-center justify-between gap-3 rounded-lg border border-white/[0.05] bg-[#0B0F17] px-4 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2 text-slate-300">
            <span className="shrink-0 font-mono text-[11px] font-semibold uppercase text-cyan-400">
              Radio
            </span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="truncate">{latestCallout.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setRadioOpen(true)}
            className="shrink-0 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
          >
            Open Radio →
          </button>
        </div>
      )}

      {/* DEDICATED ENGINEER RADIO RAIL (collapsible 4 cols) */}
      {isRadioVisible && (
      <aside
        data-testid="pitwall-radio-panel"
        className="flex h-[540px] min-w-0 flex-col overflow-hidden rounded-xl border border-white/[0.06] bg-[#0F141E] p-5 lg:sticky lg:top-[76px] lg:col-span-4 lg:h-[calc(100vh-100px)]"
      >
        <div className="border-b border-white/[0.06] pb-3.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-100">Live Pit Radio</h2>
              <p className="text-xs text-slate-400 truncate" data-testid="live-voice-status-text">
                {trafficQuietActive
                  ? 'Traffic · coaching muted (spotter only)'
                  : liveVoiceStatus === 'listening'
                    ? liveVoicePhase === 'user_speaking'
                      ? 'Hearing you — speak naturally'
                      : liveVoicePhase === 'thinking'
                        ? 'Engineer processing your radio...'
                        : 'Live voice active — speak anytime'
                    : liveVoiceStatus === 'speaking'
                      ? 'Engineer speaking live'
                      : liveVoiceStatus === 'connecting'
                        ? 'Connecting live audio...'
                        : 'Real-time voice & coaching feed'}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onTestAudio && liveVoiceStatus === 'disconnected' && (
                <button
                  type="button"
                  onClick={onTestAudio}
                  data-testid="standby-test-audio-btn"
                  title="Play a quick voice check to confirm your speakers work"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white cursor-pointer whitespace-nowrap"
                >
                  <Volume2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>Test</span>
                </button>
              )}

              <button
                type="button"
                data-testid="quick-voice-profile-btn"
                title={`Click to cycle radio style — currently ${VOICE_PROFILE_DEFS[currentVoiceMode].label}`}
                onClick={() =>
                  onUpdateSettings({
                    radioProtocol: nextVoiceMode,
                    ...(nextVoiceMode === 'pro_terse' && settings.verbosity === 'detailed'
                      ? { verbosity: 'minimal' }
                      : {}),
                  })
                }
                className="rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white cursor-pointer whitespace-nowrap"
              >
                {VOICE_PROFILE_DEFS[currentVoiceMode].shortLabel}
              </button>

              <button
                type="button"
                onClick={() => onUpdateSettings({ voiceEnabled: !settings.voiceEnabled })}
                aria-label={settings.voiceEnabled ? 'Mute voice radio' : 'Enable voice radio'}
                className={`inline-flex items-center rounded-lg p-1.5 text-xs cursor-pointer ${
                  settings.voiceEnabled
                    ? 'bg-white/[0.08] text-slate-100 hover:bg-white/[0.12]'
                    : 'bg-white/[0.03] text-slate-500 hover:text-slate-300'
                }`}
              >
                {settings.voiceEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
                aria-label="Radio coaching filters"
                data-testid="radio-filters-btn"
                className={`inline-flex items-center rounded-lg p-1.5 text-xs cursor-pointer ${
                  filtersOpen
                    ? 'bg-cyan-500/15 text-cyan-200'
                    : 'bg-white/[0.04] text-slate-400 hover:bg-white/[0.08] hover:text-slate-100'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>

              {liveVoiceStatus === 'disconnected' && (
                <button
                  type="button"
                  onClick={() => setRadioOpen(false)}
                  aria-label="Close pit radio panel"
                  className="inline-flex items-center rounded-lg p-1.5 text-xs text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {filtersOpen && (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0A0E16] p-2.5"
              data-testid="coach-focus-bar"
            >
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'braking', label: 'Braking' },
                    { id: 'apex_line', label: 'Apex' },
                    { id: 'throttle_exit', label: 'Exit' },
                  ] as Array<{ id: CoachFocusMode; label: string }>
                ).map((opt) => {
                  const isSelected = (settings.focusMode ?? 'all') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ focusMode: opt.id })}
                      className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        isSelected ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ preCornerCuesEnabled: !(settings.preCornerCuesEnabled ?? true) })
                  }
                  data-testid="pre-corner-toggle"
                  className={`rounded px-2 py-1 font-mono text-[11px] font-medium cursor-pointer ${
                    settings.preCornerCuesEnabled ?? true
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-white/[0.04] text-slate-400'
                  }`}
                >
                  Pre-Corner: {settings.preCornerCuesEnabled ?? true ? 'ON' : 'OFF'}
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiltersOpen(false);
                      onOpenSettings();
                    }}
                    className="text-xs font-medium text-cyan-400 hover:underline cursor-pointer"
                  >
                    More →
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {liveVoiceError && (
          <div
            className="mt-3 shrink-0 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            role="alert"
          >
            {liveVoiceError}
          </div>
        )}

        {/* Scrollable Coaching Transcript */}
        <div
          className="mt-3 min-h-0 flex-1 divide-y divide-white/[0.06] overflow-y-auto pr-1"
          data-testid="pit-radio-feed"
        >
          {callouts.length === 0 ? (
            <div className="py-8 text-sm text-slate-400">
              Radio channel open. Start Live Voice or Practice Demo to hear pit wall coaching.
            </div>
          ) : (
            callouts.map((c) => {
              const severityLabel =
                c.category === 'racecraft'
                  ? 'SPOTTER'
                  : c.category === 'fuel'
                    ? 'FUEL'
                    : c.category === 'brakes'
                      ? 'BRAKES'
                      : c.category === 'tire_degradation'
                        ? 'QUESTION'
                        : c.category === 'tires' || c.category === 'tires_optimal'
                          ? 'TIRES'
                          : c.severity === 'urgent'
                            ? 'URGENT'
                            : c.severity === 'warning'
                              ? 'WARN'
                              : c.category === 'pre_corner'
                                ? 'NEXT'
                                : c.source === 'driver-radio'
                                  ? 'DRIVER'
                                  : 'COACH';
              const labelTone =
                c.severity === 'urgent' || c.category === 'fuel'
                  ? 'text-rose-400'
                  : c.category === 'brakes'
                    ? 'text-amber-400'
                    : c.category === 'tire_degradation'
                      ? 'text-amber-300'
                      : c.category === 'tires_optimal'
                        ? 'text-emerald-400'
                        : c.severity === 'warning'
                          ? 'text-amber-400'
                          : c.category === 'racecraft' || c.category === 'pre_corner'
                            ? 'text-emerald-400'
                            : c.source === 'driver-radio'
                              ? 'text-slate-400'
                              : 'text-cyan-400';

              return (
                <div key={c.id} className="py-3 first:pt-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 font-mono text-[11px]">
                      <span className={`font-semibold ${labelTone}`}>{severityLabel}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-400">Lap {c.lapNumber}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-300 whitespace-nowrap">
                        {compactCalloutCornerName(c.cornerName)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onReplayCallout(c)}
                      aria-label={`Play radio callout: ${c.cornerName}`}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-cyan-300 cursor-pointer shrink-0"
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Play</span>
                    </button>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-slate-100">{c.message}</p>
                  {c.quickReplies && c.quickReplies.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5" data-testid="callout-quick-replies">
                      {c.quickReplies.map((reply) => (
                        <button
                          key={reply}
                          type="button"
                          disabled={isAskingEngineer}
                          onClick={() => onAskEngineer(reply)}
                          className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          {reply}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Ask Coach Bar */}
        <div className="mt-3 shrink-0 border-t border-white/[0.07] pt-3">
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="radio-starter-prompts">
            {[
              { label: 'Where do I lose time?', prompt: 'Where am I losing the most time?' },
              { label: 'Brake better?', prompt: `How should I brake at Turn ${upcomingCorner.number} ${upcomingCorner.name}?` },
              { label: 'Should I box?', prompt: 'Should I pit soon or stay out?' },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={isAskingEngineer}
                onClick={() => onAskEngineer(item.prompt)}
                className="rounded-md bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/[0.09] hover:text-cyan-200 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>

          {promptsOpen && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {[
                'Safe to attack?',
                'Check my tire temps',
                'How is my consistency?',
              ].map((promptText) => (
                <button
                  key={promptText}
                  type="button"
                  disabled={isAskingEngineer}
                  onClick={() => {
                    setPromptsOpen(false);
                    onAskEngineer(promptText);
                  }}
                  className="rounded-md bg-white/[0.05] px-2 py-1 text-[11px] text-slate-300 hover:bg-white/[0.09] hover:text-cyan-200 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {promptText}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmitQuestion} className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleMic}
              aria-label={isRecording ? 'Stop recording radio message' : 'Push to talk to race coach'}
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                isRecording
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.09] hover:text-cyan-300'
              }`}
            >
              {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setPromptsOpen((v) => !v)}
              aria-expanded={promptsOpen}
              aria-label="More coaching prompts"
              data-testid="radio-prompts-btn"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                promptsOpen
                  ? 'bg-cyan-500/15 text-cyan-200'
                  : 'bg-white/[0.05] text-slate-400 hover:bg-white/[0.09] hover:text-slate-200'
              }`}
            >
              <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="Ask your AI coach..."
              aria-label="Ask AI race coach on pit radio"
              className="h-9 flex-1 min-w-0 rounded-lg border border-white/[0.1] bg-[#0B0F18] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />

            <button
              type="submit"
              disabled={!questionInput.trim() || isAskingEngineer}
              aria-label="Send message to AI coach"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-400 px-3 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isAskingEngineer ? '...' : 'Send'}</span>
            </button>
          </form>
        </div>
      </aside>
      )}
    </div>
  );
}
