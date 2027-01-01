import { useState, useEffect, useRef } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, Download, Radio, RotateCcw } from 'lucide-react';
import type {
  CarProfile,
  CoachSettings,
  HardwareInputMapping,
  HardwareInputState,
  SimConnectionStatus,
  SimGameId,
  TrackProfile,
} from '../types/telemetry';
import { SIM_GAMES } from '../data/circuitsAndCars';
import type { AutoDetectedSession } from '../engine/autoDetect';
import type { SessionPhaseOverride } from '../engine/sessionPhase';
import type { SimScenarioFault } from '../engine/telemetrySimulator';
import { buildSupportDiagnosticsReport } from '../engine/coachingExperience';

interface SimBridgeViewProps {
  selectedSim: SimGameId;
  track: TrackProfile;
  car: CarProfile;
  settings: CoachSettings;
  wsConnected: boolean;
  externalStreamActive?: boolean;
  simStatus?: SimConnectionStatus;
  autoDetectEnabled: boolean;
  detectedSession: AutoDetectedSession | null;
  hardwareState: HardwareInputState;
  hardwareMapping: HardwareInputMapping;
  hardwareDriveEnabled: boolean;
  keyboardDriveEnabled: boolean;
  activeFault?: SimScenarioFault;
  sessionPhaseOverride?: SessionPhaseOverride;
  onToggleAutoDetect: () => void;
  onToggleHardwareDrive: () => void;
  onToggleKeyboardDrive: () => void;
  onUpdateHardwareMapping: (patch: Partial<HardwareInputMapping>) => void;
  onCalibrateHardwareRest: () => void;
  onUpdateSettings: (patch: Partial<CoachSettings>) => void;
  onTestCallout: () => void;
  onResetSettings?: () => void;
  onOpenSettings?: () => void;
  onTriggerFault?: (fault: SimScenarioFault) => void;
  onManualPedalOverride?: (brake: number | null, throttle: number | null) => void;
  onChangeSessionPhaseOverride?: (mode: SessionPhaseOverride) => void;
  desktopBundleAvailable?: boolean;
}

type BindTarget = 'steering' | 'throttle' | 'brake' | 'clutch' | null;

const SAMPLE_SESSION_PAYLOADS = [
  {
    id: 'spa_499p',
    label: 'LMU · Spa + Ferrari 499P',
    simId: 'Le Mans Ultimate',
    trackName: 'Circuit de Spa-Francorchamps',
    trackLengthKm: 7.004,
    carName: 'AF Corse Ferrari 499P #51',
    carClass: 'Hypercar',
    maxRpm: 8600,
    speedKmh: 274,
    lapDistPct: 0.295,
    throttle: 0.0,
    brake: 0.91,
    clutch: 0.0,
    steeringRad: 0.04,
  },
  {
    id: 'monza_gt3',
    label: 'ACC · Monza + Porsche 911 GT3 R',
    simId: 'acc',
    trackName: 'Autodromo Nazionale Monza',
    trackLengthKm: 5.793,
    carName: 'Porsche 911 GT3 R (992)',
    carClass: 'LMGT3',
    maxRpm: 9250,
    speedKmh: 262,
    lapDistPct: 0.155,
    throttle: 0.0,
    brake: 0.88,
    clutch: 0.0,
    steeringRad: -0.02,
  },
  {
    id: 'sebring_lmp2',
    label: 'rF2 · Sebring + Oreca 07 LMP2',
    simId: 'rf2',
    trackName: 'Sebring International Raceway',
    trackLengthKm: 6.019,
    carName: 'Oreca 07 Gibson',
    carClass: 'LMP2',
    maxRpm: 8900,
    speedKmh: 248,
    lapDistPct: 0.352,
    throttle: 0.86,
    brake: 0.0,
    clutch: 0.0,
    steeringRad: -0.22,
  },
];

export function SimBridgeView({
  selectedSim,
  track,
  car,
  settings,
  wsConnected,
  externalStreamActive = false,
  simStatus,
  autoDetectEnabled,
  detectedSession,
  hardwareState,
  hardwareMapping,
  hardwareDriveEnabled,
  keyboardDriveEnabled,
  activeFault = 'none',
  sessionPhaseOverride = 'auto',
  onToggleAutoDetect,
  onToggleHardwareDrive,
  onToggleKeyboardDrive,
  onUpdateHardwareMapping,
  onCalibrateHardwareRest,
  onTriggerFault,
  onManualPedalOverride,
  onChangeSessionPhaseOverride,
  desktopBundleAvailable = false,
}: SimBridgeViewProps) {
  const [packetStatus, setPacketStatus] = useState<string | null>(null);
  const [diagCopied, setDiagCopied] = useState(false);
  const [detectedFolder, setDetectedFolder] = useState<{
    checked: boolean;
    lmuDetected: boolean;
    label: string;
    setupCount: number;
  }>({ checked: false, lmuDetected: false, label: '', setupCount: 0 });
  const [linkCheckStatus, setLinkCheckStatus] = useState<string | null>(null);
  const [isCheckingLink, setIsCheckingLink] = useState(false);
  const [bindTarget, setBindTarget] = useState<BindTarget>(null);
  const [buttonBindTarget, setButtonBindTarget] = useState<'ptt' | 'mute' | 'overlay' | null>(null);
  const [manualBrake, setManualBrake] = useState<number>(0);
  const [manualOverrideActive, setManualOverrideActive] = useState(false);
  const [faultLabOpen, setFaultLabOpen] = useState(false);
  const baselineAxesRef = useRef<number[]>([]);
  const simInfo = SIM_GAMES.find((s) => s.id === selectedSim) ?? SIM_GAMES[0];
  const isRemotePreview =
    typeof window !== 'undefined' &&
    !['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);

  const probeSimFolder = async () => {
    try {
      const resp = await fetch('/api/lmu/setups');
      if (!resp.ok) return;
      const data = await resp.json();
      setDetectedFolder({
        checked: true,
        lmuDetected: Boolean(data.lmuDetected),
        label: String(data.activeRootLabel || 'Workspace setups/lmu'),
        setupCount: Array.isArray(data.files) ? data.files.length : 0,
      });
    } catch {
      // ignore offline probe error
    }
  };

  useEffect(() => {
    void probeSimFolder();
  }, []);

  const handleTestLink = async () => {
    setIsCheckingLink(true);
    setLinkCheckStatus(null);
    try {
      const [healthResp] = await Promise.all([fetch('/api/health'), probeSimFolder()]);
      if (!healthResp.ok) {
        setLinkCheckStatus('Bridge service did not respond — restart the desktop app and retry.');
      } else {
        const health = await healthResp.json();
        const running = Boolean(health?.simStatus?.gameRunning);
        setLinkCheckStatus(
          running
            ? `Bridge OK · ${health.simStatus.gameName ?? 'Simulator'} detected.`
            : 'Bridge OK · Waiting for your sim to launch (UDP :5606 / LMU REST ready).'
        );
      }
    } catch {
      setLinkCheckStatus('Could not reach local bridge — check if Windows Firewall blocked port 3000/5606.');
    } finally {
      setIsCheckingLink(false);
    }
  };

  useEffect(() => {
    if (!bindTarget || !hardwareState.connected || hardwareState.sourceKind !== 'gamepad') {
      return;
    }
    const base = baselineAxesRef.current;
    if (base.length === 0) {
      baselineAxesRef.current = [...hardwareState.axes];
      return;
    }

    let bestAxis = -1;
    let bestDelta = 0.25;
    hardwareState.axes.forEach((val, idx) => {
      const diff = Math.abs(val - (base[idx] ?? 0));
      if (diff > bestDelta) {
        bestDelta = diff;
        bestAxis = idx;
      }
    });

    if (bestAxis >= 0) {
      const restVal = base[bestAxis] ?? 0;
      if (bindTarget === 'steering') {
        onUpdateHardwareMapping({ steeringAxis: bestAxis });
      } else if (bindTarget === 'throttle') {
        onUpdateHardwareMapping({
          throttleAxis: bestAxis,
          throttleButton: null,
          throttleRestValue: restVal,
          invertThrottle: restVal > 0.5,
        });
      } else if (bindTarget === 'brake') {
        onUpdateHardwareMapping({
          brakeAxis: bestAxis,
          brakeButton: null,
          brakeRestValue: restVal,
          invertBrake: restVal > 0.5,
        });
      } else if (bindTarget === 'clutch') {
        onUpdateHardwareMapping({
          clutchAxis: bestAxis,
          clutchButton: null,
          clutchRestValue: restVal,
          invertClutch: restVal > 0.5,
        });
      }
      setBindTarget(null);
      baselineAxesRef.current = [];
      return;
    }

    if (
      bindTarget !== 'steering' &&
      hardwareState.isStandardMapping &&
      hardwareState.pressedButtons.length > 0
    ) {
      const btnIdx = hardwareState.pressedButtons[0];
      if (bindTarget === 'throttle') {
        onUpdateHardwareMapping({ throttleButton: btnIdx, throttleAxis: null });
      } else if (bindTarget === 'brake') {
        onUpdateHardwareMapping({ brakeButton: btnIdx, brakeAxis: null });
      } else if (bindTarget === 'clutch') {
        onUpdateHardwareMapping({ clutchButton: btnIdx, clutchAxis: null });
      }
      setBindTarget(null);
      baselineAxesRef.current = [];
    }
  }, [bindTarget, hardwareState, onUpdateHardwareMapping]);

  useEffect(() => {
    if (!buttonBindTarget || !hardwareState.connected || hardwareState.sourceKind !== 'gamepad') {
      return;
    }
    if (hardwareState.pressedButtons.length === 0) return;
    const btnIdx = hardwareState.pressedButtons[0];
    if (buttonBindTarget === 'ptt') {
      onUpdateHardwareMapping({ pttButton: btnIdx });
    } else if (buttonBindTarget === 'mute') {
      onUpdateHardwareMapping({ muteButton: btnIdx });
    } else if (buttonBindTarget === 'overlay') {
      onUpdateHardwareMapping({ overlayButton: btnIdx });
    }
    setButtonBindTarget(null);
  }, [buttonBindTarget, hardwareState, onUpdateHardwareMapping]);

  const startAxisBind = (target: BindTarget) => {
    if (bindTarget === target) {
      setBindTarget(null);
      baselineAxesRef.current = [];
      return;
    }
    baselineAxesRef.current = [...hardwareState.axes];
    setBindTarget(target);
  };

  const handleSendTestPacket = async (sample?: (typeof SAMPLE_SESSION_PAYLOADS)[number]) => {
    setPacketStatus('Sending...');
    try {
      const payload = sample
        ? {
            timestampMs: Date.now(),
            simId: sample.simId,
            trackName: sample.trackName,
            trackLengthKm: sample.trackLengthKm,
            carName: sample.carName,
            carClass: sample.carClass,
            lapNumber: 2,
            lapDistPct: sample.lapDistPct,
            speedKmh: sample.speedKmh,
            rpm: Math.round(sample.maxRpm * 0.82),
            maxRpm: sample.maxRpm,
            gear: 4,
            throttle: sample.throttle,
            brake: sample.brake,
            clutch: sample.clutch,
            steeringRad: sample.steeringRad,
            latG: 0.7,
            longG: sample.brake > 0 ? -2.4 : 0.8,
            deltaSec: 0.12,
            fuelLiters: 46.2,
            tireTempC: { fl: 87, fr: 86, rl: 84, rr: 83 },
            tirePressurePsi: { fl: 26.8, fr: 26.7, rl: 26.2, rr: 26.1 },
            tireWearPct: { fl: 96, fr: 96, rl: 97, rr: 97 },
            brakeTempC: { fl: 640, fr: 635, rl: 470, rr: 465 },
            frontWheelSlip: 0.06,
            rearWheelSlip: 0.04,
            absActive: false,
            tcActive: false,
            offTrackRisk: 0.08,
            hazardAhead: false,
            hazardDistanceM: 999,
            hazardDescription: '',
            flagState: 'green',
          }
        : {
            timestampMs: Date.now(),
            simId: selectedSim,
            trackName: track.name,
            trackLengthKm: track.lengthKm,
            carName: car.name,
            carClass: car.carClass,
            lapNumber: 3,
            lapDistPct: 0.531,
            speedKmh: 288,
            rpm: 7900,
            maxRpm: car.maxRpm,
            gear: 6,
            throttle: 0,
            brake: 0.94,
            clutch: 0,
            steeringRad: 0.05,
            latG: 0.4,
            longG: -2.6,
            deltaSec: 0.14,
            fuelLiters: 42.5,
            tireTempC: { fl: 89, fr: 87, rl: 84, rr: 83 },
            tirePressurePsi: { fl: 26.8, fr: 26.7, rl: 26.2, rr: 26.1 },
            tireWearPct: { fl: 94, fr: 94, rl: 95, rr: 96 },
            brakeTempC: { fl: 680, fr: 670, rl: 490, rr: 485 },
            frontWheelSlip: 0.19,
            rearWheelSlip: 0.04,
            absActive: true,
            tcActive: false,
            offTrackRisk: 0.12,
            hazardAhead: false,
            hazardDistanceM: 999,
            hazardDescription: '',
            flagState: 'green',
          };

      const resp = await fetch('/api/telemetry/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (resp.ok) {
        setPacketStatus(
          sample
            ? `Sent ${sample.carName} @ ${sample.trackName} (${data.delivered} client(s)).`
            : `Delivered test frame (${data.delivered} client(s)).`
        );
      } else {
        setPacketStatus(data.error || 'Failed to send telemetry packet.');
      }
    } catch (err) {
      setPacketStatus(err instanceof Error ? err.message : 'Network error.');
    }
  };

  const connectionLabel =
    externalStreamActive && simStatus?.connectionState !== 'in_pit'
      ? 'Connected · On Track'
      : simStatus?.gameRunning || externalStreamActive
        ? simStatus?.connectionState === 'in_pit'
          ? 'Game Open · In Garage'
          : 'Game Open · Menus'
        : 'Waiting for Sim';

  const bindingRows: Array<{
    target: Exclude<BindTarget, null>;
    label: string;
    current: string;
    inverted: boolean;
    onToggleInvert: (checked: boolean) => void;
  }> = [
    {
      target: 'steering',
      label: 'Steering',
      current: `Axis ${hardwareMapping.steeringAxis}`,
      inverted: hardwareMapping.invertSteering,
      onToggleInvert: (checked) => onUpdateHardwareMapping({ invertSteering: checked }),
    },
    {
      target: 'throttle',
      label: 'Throttle',
      current:
        hardwareMapping.throttleButton !== null
          ? `Btn ${hardwareMapping.throttleButton}`
          : `Axis ${hardwareMapping.throttleAxis ?? '—'}`,
      inverted: hardwareMapping.invertThrottle,
      onToggleInvert: (checked) => onUpdateHardwareMapping({ invertThrottle: checked }),
    },
    {
      target: 'brake',
      label: 'Brake',
      current:
        hardwareMapping.brakeButton !== null
          ? `Btn ${hardwareMapping.brakeButton}`
          : `Axis ${hardwareMapping.brakeAxis ?? '—'}`,
      inverted: hardwareMapping.invertBrake,
      onToggleInvert: (checked) => onUpdateHardwareMapping({ invertBrake: checked }),
    },
    {
      target: 'clutch',
      label: 'Clutch',
      current:
        hardwareMapping.clutchButton !== null
          ? `Btn ${hardwareMapping.clutchButton}`
          : `Axis ${hardwareMapping.clutchAxis ?? '—'}`,
      inverted: hardwareMapping.invertClutch,
      onToggleInvert: (checked) => onUpdateHardwareMapping({ invertClutch: checked }),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-5 sm:pr-12">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-slate-100">
            Connect Sim
          </h2>
          <p className="mt-1 text-[13px] text-slate-400">
            Link {simInfo.name} for live telemetry, or bind a USB wheel and pedals directly.
          </p>
        </div>
        <span
          className={`text-xs font-medium whitespace-nowrap shrink-0 ${
            wsConnected ? 'text-emerald-400' : 'text-amber-400'
          }`}
        >
          {wsConnected ? 'Bridge Ready' : 'Connecting…'}
        </span>
      </div>

      {/* Main 2-column flat layout — hairline dividers, zero nested boxes */}
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* Left: Sim Connection */}
        <section className="space-y-6 lg:col-span-6" data-testid="sim-diagnostics-card">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Telemetry Status</h3>
              <span
                className={`text-xs font-medium ${
                  externalStreamActive && simStatus?.connectionState !== 'in_pit'
                    ? 'text-emerald-400'
                    : simStatus?.gameRunning || externalStreamActive
                      ? 'text-amber-300'
                      : 'text-slate-400'
                }`}
              >
                {connectionLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4 border-t border-white/[0.06] pt-3 text-xs sm:grid-cols-4">
              <div>
                <div className="text-slate-500">Sim</div>
                <div className="mt-0.5 font-medium text-slate-200">
                  {simStatus?.gameRunning ? simStatus.gameName ?? 'Detected' : 'Not running'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">State</div>
                <div className="mt-0.5 font-medium text-slate-200">
                  {simStatus?.connectionState === 'on_track'
                    ? 'On Track'
                    : simStatus?.connectionState === 'in_pit'
                      ? 'In Pits'
                      : simStatus?.connectionState === 'menus'
                        ? 'Menus'
                        : 'Standby'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Source</div>
                <div className="mt-0.5 font-mono text-cyan-300">
                  {simStatus?.source === 'lmu-rest'
                    ? 'LMU REST'
                    : simStatus?.source === 'shared-memory'
                      ? 'Shared Mem'
                      : simStatus?.source === 'udp-5606'
                        ? 'UDP :5606'
                        : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Data</div>
                <div className="mt-0.5 font-medium text-slate-200">
                  {simStatus?.telemetryQuality === 'full'
                    ? 'Full'
                    : simStatus?.telemetryQuality === 'partial_rest'
                      ? 'LMU Native'
                      : '—'}
                </div>
              </div>
            </div>

            {simStatus?.note && <p className="text-xs text-slate-400">{simStatus.note}</p>}

            <p data-testid="lmu-legality-card" className="text-xs text-emerald-300/90">
              ✓ Read-only telemetry — zero DLL injection, safe for online racing.
            </p>
            <p className="text-xs text-slate-400">
              {wsConnected
                ? 'Auto-reconnect active — recovers silently if your sim restarts or wakes from sleep.'
                : 'Reconnecting to local telemetry bridge automatically in the background…'}
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="copy-diagnostics-btn"
                onClick={async () => {
                  const report = buildSupportDiagnosticsReport({
                    simStatus,
                    externalStreamActive: Boolean(externalStreamActive),
                    isLiveRunning: false,
                    settings,
                    trackName: track.name,
                    carName: car.name,
                    viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
                    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
                  });
                  try {
                    await navigator.clipboard.writeText(report);
                    setDiagCopied(true);
                    window.setTimeout(() => setDiagCopied(false), 1800);
                  } catch {
                    setDiagCopied(false);
                  }
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.07] cursor-pointer whitespace-nowrap"
              >
                {diagCopied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
                <span>{diagCopied ? 'Copied Diagnostics' : 'Copy Diagnostics'}</span>
              </button>
              <button
                type="button"
                data-testid="export-diagnostics-btn"
                onClick={() => {
                  const report = buildSupportDiagnosticsReport({
                    simStatus,
                    externalStreamActive: Boolean(externalStreamActive),
                    isLiveRunning: false,
                    settings,
                    trackName: track.name,
                    carName: car.name,
                    viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
                    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
                  });
                  const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'apex-engineer-diagnostics.txt';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.07] cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Export Log</span>
              </button>
            </div>

            {isRemotePreview && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
                Cloud Preview cannot see games running on your PC. Download the Windows app below for automatic Le Mans Ultimate detection.
              </p>
            )}
          </div>

          {/* Primary Desktop App Download */}
          <div className="space-y-3 border-t border-white/[0.06] pt-5">
            <h3 className="text-sm font-semibold text-slate-100">Windows Desktop App</h3>
            <p className="text-xs leading-relaxed text-slate-400">
              Run <code className="font-mono text-slate-200">ApexEngineer.exe</code> locally for automatic LMU, rF2, and ACC telemetry with no browser tabs or setup scripts.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {desktopBundleAvailable ? (
                <>
                  <a
                    href="/api/download-desktop-bundle"
                    download="ApexEngineer-Windows.zip"
                    data-testid="download-desktop-zip-btn"
                    className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download for Windows (.zip)</span>
                  </a>
                  <a
                    href="/api/bridge/script"
                    download="apex-engineer-bridge.mjs"
                    className="inline-flex h-9 items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Bridge Script (.mjs)</span>
                  </a>
                </>
              ) : (
                <>
                  <a
                    href="/api/bridge/script"
                    download="apex-engineer-bridge.mjs"
                    data-testid="download-bridge-script-btn"
                    className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download Bridge Script (.mjs)</span>
                  </a>
                  <button
                    type="button"
                    disabled
                    data-testid="download-desktop-zip-btn"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-500 cursor-not-allowed whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Windows .zip not built on server</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleTestLink}
                disabled={isCheckingLink}
                data-testid="test-sim-link-btn"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.05] disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
              >
                <span>{isCheckingLink ? 'Scanning…' : 'Scan / Test Link'}</span>
              </button>
            </div>
            {!desktopBundleAvailable && (
              <p className="text-[11px] leading-relaxed text-slate-400">
                Portable <code className="font-mono text-slate-300">ApexEngineer.exe</code> is built locally with <code className="font-mono text-slate-300">npm run build:release</code>. Use the Bridge Script (<code className="font-mono text-slate-300">.mjs</code>) above for immediate live telemetry.
              </p>
            )}

            {detectedFolder.checked && (
              <p className="text-[11px] text-slate-400" data-testid="detected-sim-folder">
                Setup folder:{' '}
                <span className="font-mono text-slate-200">{detectedFolder.label}</span>
                {' · '}
                {detectedFolder.lmuDetected
                  ? `LMU folder found (${detectedFolder.setupCount} .svm)`
                  : 'Default workspace fallback (custom Steam libraries supported)'}
              </p>
            )}

            {linkCheckStatus && (
              <p className="text-xs text-emerald-400" role="status" data-testid="sim-link-check-status">
                {linkCheckStatus}
              </p>
            )}

            <p className="text-[11px] text-slate-500">
              Allow Private Networks if Windows Firewall prompts on launch.
            </p>
          </div>

          {/* Auto-Detection */}
          <div className="space-y-3 border-t border-white/[0.06] pt-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Auto-Detect Car &amp; Track</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Switch profile automatically when telemetry identifies a session.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleAutoDetect}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  autoDetectEnabled
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'bg-white/[0.05] text-slate-400 hover:text-slate-200'
                }`}
              >
                {autoDetectEnabled ? 'Auto: ON' : 'Auto: OFF'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <div>
                <div className="text-slate-500">Active Sim</div>
                <div className="mt-0.5 font-medium text-slate-200">{simInfo.name}</div>
              </div>
              <div>
                <div className="text-slate-500">Track</div>
                <div className="mt-0.5 truncate font-medium text-slate-200">{track.name}</div>
              </div>
              <div>
                <div className="text-slate-500">Car</div>
                <div className="mt-0.5 truncate font-medium text-slate-200">{car.name}</div>
              </div>
            </div>

            {detectedSession && (detectedSession.rawTrackName || detectedSession.rawCarName) && (
              <p className="text-[11px] text-emerald-400">
                Last detected: {detectedSession.rawCarName ?? '—'} @ {detectedSession.rawTrackName ?? '—'}
              </p>
            )}
          </div>
        </section>

        {/* Right: Wheel & Pedals */}
        <section className="space-y-6 lg:col-span-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Wheel &amp; Pedals</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleHardwareDrive}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    hardwareDriveEnabled
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : 'bg-white/[0.05] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {hardwareDriveEnabled ? 'Wheel Input: ON' : 'Wheel Input: OFF'}
                </button>
                <button
                  type="button"
                  onClick={onToggleKeyboardDrive}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    keyboardDriveEnabled
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-white/[0.05] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {keyboardDriveEnabled ? 'WASD: ON' : 'WASD: OFF'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-xs">
              <span className="text-slate-300" data-testid="hardware-device-name">
                {hardwareState.connected
                  ? hardwareState.deviceName
                  : 'No USB device detected — press any pedal or button to wake.'}
              </span>
              {hardwareState.connected && hardwareState.sourceKind === 'gamepad' && (
                <button
                  type="button"
                  onClick={onCalibrateHardwareRest}
                  className="text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer whitespace-nowrap"
                >
                  Zero rest pedals
                </button>
              )}
            </div>

            {/* Live Bars */}
            <div className="grid grid-cols-2 gap-4 pt-1 font-mono text-xs tabular-nums sm:grid-cols-4">
              <div>
                <div className="mb-1.5 flex justify-between text-[11px]">
                  <span className="text-slate-400">Throttle</span>
                  <span className="text-emerald-400">{Math.round(hardwareState.throttle * 100)}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-75"
                    style={{ width: `${Math.round(hardwareState.throttle * 100)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-[11px]">
                  <span className="text-slate-400">Brake</span>
                  <span className="text-rose-400">{Math.round(hardwareState.brake * 100)}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full bg-rose-500 transition-all duration-75"
                    style={{ width: `${Math.round(hardwareState.brake * 100)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-[11px]">
                  <span className="text-slate-400">Clutch</span>
                  <span className="text-cyan-400">{Math.round(hardwareState.clutch * 100)}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full bg-cyan-400 transition-all duration-75"
                    style={{ width: `${Math.round(hardwareState.clutch * 100)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-[11px]">
                  <span className="text-slate-400">Steer</span>
                  <span className="text-slate-200">{hardwareState.steeringDeg}°</span>
                </div>
                <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div className="absolute left-1/2 top-0 h-full w-px bg-slate-500" />
                  <div
                    className="absolute top-0 h-full w-2 -translate-x-1/2 rounded-full bg-cyan-400 transition-all duration-75"
                    style={{ left: `${50 + hardwareState.steeringNormalized * 46}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Axis & Pedal Binding */}
          <div className="space-y-2 border-t border-white/[0.06] pt-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Axis Binding</h3>
              {bindTarget && (
                <span className="text-xs font-medium text-amber-300">
                  Move {bindTarget} now…
                </span>
              )}
            </div>

            <div className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
              {bindingRows.map((row) => (
                <div key={row.target} className="flex items-center justify-between py-2.5 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="w-16 font-medium text-slate-200">{row.label}</span>
                    <span className="font-mono text-[11px] text-slate-500">{row.current}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={row.inverted}
                      onClick={() => row.onToggleInvert(!row.inverted)}
                      className={`h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        row.inverted
                          ? 'bg-cyan-500/15 text-cyan-300'
                          : 'bg-white/[0.03] text-slate-400 hover:bg-white/[0.07] hover:text-slate-200'
                      }`}
                    >
                      {row.inverted ? 'Inverted' : 'Invert'}
                    </button>
                    <button
                      type="button"
                      onClick={() => startAxisBind(row.target)}
                      className={`h-7 rounded-md px-2.5 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                        bindTarget === row.target
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                      }`}
                    >
                      {bindTarget === row.target ? 'Listening…' : 'Bind'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Wheel & Radio Buttons */}
          <div
            className="space-y-2 border-t border-white/[0.06] pt-5"
            data-testid="wheel-radio-button-bindings"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Wheel &amp; Radio Buttons</h3>
              {buttonBindTarget && (
                <span className="text-xs font-medium text-amber-300">
                  Press button for {buttonBindTarget.toUpperCase()}…
                </span>
              )}
            </div>
            <div className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
              {(() => {
                const usedCounts = new Map<number, string[]>();
                const trackBtn = (btn: number | null | undefined, name: string) => {
                  if (btn === null || btn === undefined) return;
                  const list = usedCounts.get(btn) ?? [];
                  list.push(name);
                  usedCounts.set(btn, list);
                };
                trackBtn(hardwareMapping.throttleButton, 'Throttle');
                trackBtn(hardwareMapping.brakeButton, 'Brake');
                trackBtn(hardwareMapping.clutchButton, 'Clutch');
                trackBtn(hardwareMapping.pttButton, 'PTT / Voice');
                trackBtn(hardwareMapping.muteButton, 'Mute Radio');
                trackBtn(hardwareMapping.overlayButton, 'Focus Overlay');

                return (
                  [
                    {
                      id: 'ptt' as const,
                      label: 'PTT / Voice',
                      current: hardwareMapping.pttButton ?? null,
                      clear: () => onUpdateHardwareMapping({ pttButton: null }),
                    },
                    {
                      id: 'mute' as const,
                      label: 'Mute Radio',
                      current: hardwareMapping.muteButton ?? null,
                      clear: () => onUpdateHardwareMapping({ muteButton: null }),
                    },
                    {
                      id: 'overlay' as const,
                      label: 'Focus Overlay',
                      current: hardwareMapping.overlayButton ?? null,
                      clear: () => onUpdateHardwareMapping({ overlayButton: null }),
                    },
                  ]
                ).map((row) => {
                  const conflicts =
                    row.current !== null
                      ? (usedCounts.get(row.current) ?? []).filter((n) => n !== row.label)
                      : [];
                  return (
                    <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-24 font-medium text-slate-200">{row.label}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {row.current !== null ? `Btn ${row.current}` : 'Unbound'}
                        </span>
                        {conflicts.length > 0 && (
                          <span
                            data-testid={`wheel-conflict-${row.id}`}
                            className="text-[11px] font-medium text-amber-300"
                          >
                            Also {conflicts.join(', ')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {row.current !== null && (
                          <button
                            type="button"
                            onClick={row.clear}
                            className="h-7 rounded-md bg-white/[0.03] px-2.5 text-[11px] font-medium text-slate-400 hover:bg-white/[0.07] hover:text-slate-200 cursor-pointer transition-colors"
                          >
                            Clear
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid={`bind-wheel-${row.id}`}
                          onClick={() =>
                            setButtonBindTarget((prev) => (prev === row.id ? null : row.id))
                          }
                          className={`h-7 rounded-md px-2.5 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                            buttonBindTarget === row.id
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                          }`}
                        >
                          {buttonBindTarget === row.id ? 'Listening…' : 'Bind'}
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </section>
      </div>

      {/* Bottom: Collapsible Practice Sandbox & Testing Tools */}
      {(onTriggerFault || onChangeSessionPhaseOverride) && (
        <section
          className="border-t border-white/[0.06] pt-5"
          data-testid="sim-fault-test-lab"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setFaultLabOpen((v) => !v)}
              aria-expanded={faultLabOpen}
              data-testid="toggle-fault-lab-btn"
              className="flex flex-1 items-center gap-2.5 text-left cursor-pointer"
            >
              {faultLabOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              )}
              <div>
                <h3 className="text-sm font-semibold text-slate-200">
                  Practice Sandbox &amp; Scenario Testing
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Test simulated sessions, spotter hazards, and faults without launching the game.
                </p>
              </div>
            </button>

            {faultLabOpen && onTriggerFault && (
              <button
                type="button"
                onClick={() => {
                  onTriggerFault('none');
                  setManualOverrideActive(false);
                  setManualBrake(0);
                  onManualPedalOverride?.(null, null);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.05] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear Fault</span>
              </button>
            )}
          </div>

          {faultLabOpen && (
            <div className="mt-5 space-y-5 pl-6">
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-400">Simulated Telemetry Packets</div>
                <div className="flex flex-wrap items-center gap-2">
                  {SAMPLE_SESSION_PAYLOADS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => handleSendTestPacket(sample)}
                      data-testid={`test-autodetect-${sample.id}`}
                      className="rounded-lg border border-white/[0.08] px-3 py-1.5 font-mono text-[11px] text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {sample.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleSendTestPacket()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Send Current Session</span>
                  </button>
                </div>
                {packetStatus && (
                  <p className="text-xs text-emerald-400" role="status">
                    {packetStatus}
                  </p>
                )}
              </div>

              {onChangeSessionPhaseOverride && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.05] pt-4">
                  <span className="text-xs font-medium text-slate-400">Session Phase Override</span>
                  <div
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-white/[0.04] p-1"
                    data-testid="session-phase-selector"
                  >
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'practice', label: 'Practice' },
                        { id: 'qualifying', label: 'Qualifying' },
                        { id: 'race', label: 'Race' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeSessionPhaseOverride(opt.id)}
                        data-testid={`session-phase-${opt.id}-btn`}
                        aria-pressed={sessionPhaseOverride === opt.id}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          sessionPhaseOverride === opt.id
                            ? 'bg-cyan-500/20 text-cyan-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {onTriggerFault && (
                <div className="grid grid-cols-1 gap-5 border-t border-white/[0.05] pt-4 lg:grid-cols-2">
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-400">Spotter &amp; Track Hazards</div>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { id: 'side_by_side', label: 'Car Left', testid: 'sim-side-by-side-btn', tone: 'rose' },
                        { id: 'side_by_side_right', label: 'Car Right', testid: 'sim-car-right-btn', tone: 'rose' },
                        { id: 'crash_ahead', label: 'Accident Ahead', testid: 'sim-crash-ahead-btn', tone: 'amber' },
                        { id: 'rival_attack', label: 'Rival Passing Behind', testid: 'sim-rival-attack-btn', tone: 'amber' },
                        { id: 'attack_chance', label: 'Attack Opportunity', testid: 'sim-attack-chance-btn', tone: 'emerald' },
                      ].map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => onTriggerFault(btn.id as SimScenarioFault)}
                          data-testid={btn.testid}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            activeFault === btn.id
                              ? btn.tone === 'rose'
                                ? 'border-rose-400 bg-rose-500/15 text-rose-200'
                                : btn.tone === 'emerald'
                                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                                  : 'border-amber-400 bg-amber-500/15 text-amber-200'
                              : 'border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                          }`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-400">Driving &amp; Car Faults</div>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { id: 'late_brake', label: 'Late Brake' },
                        { id: 'lockup', label: 'Front Lockup' },
                        { id: 'snap_oversteer', label: 'Exit Snap' },
                        { id: 'self_crash', label: 'Simulate Crash', testid: 'sim-self-crash-btn', tone: 'rose' },
                        { id: 'cold_tires', label: 'Cold Tires', testid: 'sim-cold-tires-btn' },
                        { id: 'overheat_tires', label: 'Tire Overheat', testid: 'sim-overheat-tires-btn' },
                        { id: 'degraded_tires', label: 'Worn Tires', testid: 'sim-degraded-tires-btn' },
                        { id: 'brake_overheat', label: 'Brake Overheat', testid: 'sim-brake-overheat-btn' },
                        { id: 'low_fuel', label: 'Low Fuel', testid: 'sim-low-fuel-btn' },
                        { id: 'formation_lap', label: 'Formation Lap', testid: 'sim-formation-lap-btn' },
                        { id: 'pit_speeding', label: 'Pit Speeding', testid: 'sim-pit-speeding-btn', tone: 'rose' },
                        { id: 'rain_onset', label: 'Rain Onset', testid: 'sim-rain-onset-btn' },
                        { id: 'drying_track', label: 'Drying Track', testid: 'sim-drying-track-btn' },
                      ].map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => onTriggerFault(btn.id as SimScenarioFault)}
                          data-testid={btn.testid}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            activeFault === btn.id
                              ? btn.tone === 'rose'
                                ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                                : 'border-amber-400 bg-amber-500/15 text-amber-200'
                              : btn.tone === 'rose'
                                ? 'border-rose-500/35 text-rose-200 hover:border-rose-400'
                                : 'border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                          }`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {onManualPedalOverride && (
                <div className="flex flex-wrap items-center gap-4 border-t border-white/[0.05] pt-4">
                  <label htmlFor="manual-brake-override" className="text-xs font-medium text-slate-400">
                    Manual Brake Override ({manualOverrideActive ? `${Math.round(manualBrake * 100)}%` : 'Auto'})
                  </label>
                  <input
                    id="manual-brake-override"
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(manualBrake * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      setManualBrake(v);
                      setManualOverrideActive(v > 0);
                      onManualPedalOverride(v > 0 ? v : null, null);
                    }}
                    className="h-1.5 w-48 accent-rose-500 cursor-pointer"
                  />
                  {manualOverrideActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualOverrideActive(false);
                        setManualBrake(0);
                        onManualPedalOverride(null, null);
                      }}
                      className="text-xs text-cyan-400 hover:underline cursor-pointer"
                    >
                      Release
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
