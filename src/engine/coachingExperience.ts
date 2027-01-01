import type {
  CoachSettings,
  DriverProfile,
  DriverSkillMetrics,
  SimConnectionStatus,
  TelemetryFrame,
} from '../types/telemetry';

export interface ThenVsNowMetric {
  label: string;
  deltaText: string;
  improved: boolean;
}

export interface ThenVsNowSummary {
  hasComparison: boolean;
  headline: string;
  subline: string;
  metrics: ThenVsNowMetric[];
}

/**
 * Compares the driver's earliest logged stint against their latest snapshot
 * (compound memory pattern) without inventing fake progress numbers.
 */
export function computeThenVsNowSummary(profile: DriverProfile): ThenVsNowSummary {
  const history = profile.historyLog ?? [];
  if (history.length >= 2) {
    const first = history[0];
    const latest = history[history.length - 1];
    const consDiff = Math.round(latest.brakingConsistencyPct - first.brakingConsistencyPct);
    const trailDiff = Math.round(latest.avgTrailBrakeScore - first.avgTrailBrakeScore);
    const deltaDiff = latest.avgDeltaSec - first.avgDeltaSec; // negative = faster

    const metrics: ThenVsNowMetric[] = [
      {
        label: 'Consistency',
        deltaText: `${consDiff >= 0 ? '+' : ''}${consDiff}%`,
        improved: consDiff >= 0,
      },
      {
        label: 'Trail-Brake',
        deltaText: `${trailDiff >= 0 ? '+' : ''}${trailDiff} pts`,
        improved: trailDiff >= 0,
      },
      {
        label: 'Avg Pace',
        deltaText: `${deltaDiff <= 0 ? '' : '+'}${deltaDiff.toFixed(2)}s`,
        improved: deltaDiff <= 0,
      },
    ];

    const headline =
      deltaDiff <= -0.05
        ? `You are ${Math.abs(deltaDiff).toFixed(2)}s faster than your first logged stint.`
        : consDiff >= 3
          ? `Braking consistency is up ${consDiff}% since your first logged stint.`
          : trailDiff >= 3
            ? `Trail-braking score improved by ${trailDiff} pts over your baseline.`
            : `Holding steady across ${history.length} logged stints — keep chasing one corner at a time.`;

    return {
      hasComparison: true,
      headline,
      subline: `Stint 1 vs Stint ${history.length} · ${profile.habits.lapsAnalyzed} total laps analyzed`,
      metrics,
    };
  }

  return {
    hasComparison: false,
    headline: 'Complete 2 stints to unlock your Then vs Now comparison.',
    subline:
      profile.habits.lapsAnalyzed > 0
        ? `${profile.habits.lapsAnalyzed} lap${profile.habits.lapsAnalyzed === 1 ? '' : 's'} logged so far — finish another stint to see real growth.`
        : 'Every lap you drive automatically builds your personal coaching memory.',
    metrics: [],
  };
}

export interface TodayGoal {
  id: string;
  title: string;
  subtitle: string;
  progressPct: number;
  progressLabel: string;
  completed: boolean;
}

/**
 * Generates a single achievable, low-cognitive-load micro-mission for today's
 * session based on the driver's real weaknesses and history.
 */
export function buildTodayGoal(params: {
  profile: DriverProfile;
  skillMetrics?: DriverSkillMetrics;
  frame: TelemetryFrame;
  goalVariant?: number;
}): TodayGoal {
  const { profile, skillMetrics, frame, goalVariant = 0 } = params;
  const topDrill = skillMetrics?.topLossDrills?.[0] ?? null;
  const slot = ((goalVariant % 3) + 3) % 3;

  if (slot === 0 && topDrill) {
    const hasLoggedHistory = (profile.historyLog?.length ?? 0) > 0;
    const hasDrivenBeyondLap1 = frame.lapNumber > 1;
    const cleanLapBonus = hasDrivenBeyondLap1 && frame.offTrackRisk < 0.25 ? 0.5 : 0;
    const progressRatio =
      hasLoggedHistory || hasDrivenBeyondLap1
        ? Math.min(1, cleanLapBonus + Math.min(0.5, (profile.habits.avgTrailBrakeScore / 100) * 0.5))
        : 0;
    const pct = Math.round(progressRatio * 100);
    return {
      id: `corner-${topDrill.cornerId}`,
      title: `Shave ${topDrill.timeLostSec.toFixed(2)}s at T${topDrill.cornerNumber} ${topDrill.cornerName}`,
      subtitle: topDrill.actionDrill,
      progressPct: pct,
      progressLabel: pct >= 100 ? 'Goal hit' : `${pct}%`,
      completed: pct >= 100,
    };
  }

  if (slot === 1) {
    const target = 80;
    const current = Math.round(profile.habits.avgTrailBrakeScore);
    const pct = Math.max(0, Math.min(100, Math.round((current / target) * 100)));
    return {
      id: 'trail-brake-80',
      title: `Push Trail-Brake score to ${target}+`,
      subtitle: 'Bleed brake pressure gently down to the apex instead of releasing abruptly.',
      progressPct: pct,
      progressLabel: `${current}/${target}`,
      completed: current >= target,
    };
  }

  const targetLaps = 3;
  const currentLaps = Math.min(targetLaps, Math.max(0, profile.habits.lapsAnalyzed));
  const pct = Math.round((currentLaps / targetLaps) * 100);
  return {
    id: 'clean-laps-3',
    title: `Log ${targetLaps} consistent laps`,
    subtitle: 'Stay inside track limits and build steady brake markers before chasing tenths.',
    progressPct: pct,
    progressLabel: `${currentLaps}/${targetLaps} laps`,
    completed: currentLaps >= targetLaps,
  };
}

export interface SupportDiagnosticsInput {
  simStatus?: SimConnectionStatus;
  externalStreamActive: boolean;
  isLiveRunning: boolean;
  settings: CoachSettings;
  audioUnlocked?: boolean;
  trackName: string;
  carName: string;
  userAgent?: string;
  viewport?: string;
}

/**
 * Produces a privacy-clean, plain-text diagnostics snapshot for 1-click copy or
 * export — intentionally excludes API keys, emails, and local file paths.
 */
export function buildSupportDiagnosticsReport(input: SupportDiagnosticsInput): string {
  const { simStatus, externalStreamActive, isLiveRunning, settings } = input;
  const lastPacketAge =
    simStatus?.lastPacketAtMs && Number.isFinite(simStatus.lastPacketAtMs)
      ? `${Math.max(0, Math.round((Date.now() - simStatus.lastPacketAtMs) / 1000))}s ago`
      : 'never';

  return [
    'ApexEngineer Support Diagnostics',
    `Timestamp: ${new Date().toISOString()}`,
    `Mode: ${externalStreamActive ? 'Live Sim' : isLiveRunning ? 'Practice Demo' : 'Standby'}`,
    `Sim Running: ${simStatus?.gameRunning ? simStatus.gameName ?? 'Yes' : 'No'}`,
    `Connection State: ${simStatus?.connectionState ?? 'offline'}`,
    `Telemetry Source: ${simStatus?.source ?? 'none'} (quality: ${simStatus?.telemetryQuality ?? 'none'})`,
    `Last Packet: ${lastPacketAge}`,
    `Track / Car: ${input.trackName} / ${input.carName}`,
    `Voice Enabled: ${settings.voiceEnabled ? 'Yes' : 'No'} · Protocol: ${settings.radioProtocol ?? 'endurance_calm'} · Pre-Corner: ${settings.preCornerCuesEnabled ? 'ON' : 'OFF'}`,
    `Audio Unlocked: ${input.audioUnlocked ? 'Yes' : 'Not yet'}`,
    `Viewport: ${input.viewport ?? 'unknown'}`,
    `Browser: ${input.userAgent ?? 'unknown'}`,
  ].join('\n');
}

/**
 * Builds a clean URL that opens Drive HUD directly in chromeless overlay mode
 * on a phone or tablet sitting next to the steering wheel.
 */
export function buildCompanionHudUrl(origin: string, trackId: string, carId: string): string {
  const base = origin.replace(/\/+$/, '');
  const params = new URLSearchParams({
    view: 'cockpit',
    overlay: '1',
    track: trackId,
    car: carId,
  });
  return `${base}/?${params.toString()}`;
}
