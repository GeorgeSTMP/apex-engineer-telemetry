import type {
  CalloutCategory,
  CalloutSeverity,
  CarProfile,
  CoachCallout,
  CornerComparison,
  LapRecord,
  TelemetryFrame,
  TrackProfile,
} from '../types/telemetry';

export type RadioChannel = 'spotter' | 'engineer' | 'coach';

export type EarconKind =
  | 'hazard'
  | 'spotter'
  | 'warning'
  | 'pit_confirm'
  | 'coaching'
  | 'info';

export interface EarconToneStep {
  freqHz: number;
  durationMs: number;
  delayMs: number;
  type: OscillatorType;
  gain: number;
}

export interface EarconProfile {
  kind: EarconKind;
  steps: EarconToneStep[];
}

export interface ShiftLightLed {
  index: number;
  zone: 'green' | 'amber' | 'red' | 'blue';
  lit: boolean;
}

export interface ShiftLightsState {
  leds: ShiftLightLed[];
  rpmPct: number;
  isShiftFlash: boolean;
  isPitLimiter: boolean;
  activeCount: number;
}

export type MiniSectorStatus = 'faster' | 'neutral' | 'slower' | 'big_loss';

export interface MiniSectorSegment {
  index: number;
  startPct: number;
  endPct: number;
  deltaSec: number;
  status: MiniSectorStatus;
}

export interface BrakingPhaseScore {
  initialHitPct: number;
  trailDecayPct: number;
  releaseSmoothPct: number;
  overallPct: number;
  headline: string;
}

export interface StintDegradationPoint {
  lapNumber: number;
  lapTimeSec: number;
  avgTireWearPct: number | null;
  deltaFromBestSec: number;
  isCliff: boolean;
}

export interface StintDegradationSeries {
  points: StintDegradationPoint[];
  bestLapSec: number;
  slowestLapSec: number;
  cliffLapNumber: number | null;
  wearDropPerLapPct: number | null;
  paceDropPerLapSec: number;
  hasMeasuredWear: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrapDistDiff(pct: number, start: number, end: number): boolean {
  if (start <= end) {
    return pct >= start && pct <= end;
  }
  return pct >= start || pct <= end;
}

/**
 * Braking-Zone Suppression ("The Apex Rule"):
 * Suppresses non-urgent routine radio calls when the driver is actively braking,
 * inside a corner braking-to-apex window, or carrying heavy steering lock at speed.
 */
export function isBrakingOrApexZone(
  frame: Pick<TelemetryFrame, 'brake' | 'lapDistPct' | 'steeringRad' | 'speedKmh'>,
  track: Pick<TrackProfile, 'corners'> | null | undefined,
  _car?: Pick<CarProfile, 'carClass'> | null
): boolean {
  if (frame.brake >= 0.15) return true;
  if (Math.abs(frame.steeringRad) >= 0.24 && frame.speedKmh >= 95) return true;

  if (track && Array.isArray(track.corners)) {
    for (const corner of track.corners) {
      const zoneStart = Math.max(0, corner.brakeMarkerPct - 0.004);
      const zoneEnd = Math.min(1, corner.apexPct + 0.008);
      if (wrapDistDiff(frame.lapDistPct, zoneStart, zoneEnd) && frame.speedKmh >= 65) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Infers which distinct radio channel voice/filter to apply.
 * Spotter is dry & directional; Engineer gets subtle intercom bandpass; Coach is warm & centered.
 */
export function inferRadioChannel(
  callout: Pick<CoachCallout, 'category' | 'message'>
): RadioChannel {
  const msg = callout.message.toLowerCase();
  const hasDirectionalSpotter =
    /\b(car left|car right|clear left|clear right|still left|still right|all clear|on your left|on your right)\b/.test(
      msg
    );
  if (callout.category === 'hazard' || callout.category === 'racecraft' || hasDirectionalSpotter) {
    return hasDirectionalSpotter || callout.category === 'hazard' ? 'spotter' : 'engineer';
  }
  if (
    callout.category === 'fuel' ||
    callout.category === 'strategy' ||
    callout.category === 'tires' ||
    callout.category === 'tire_degradation' ||
    callout.category === 'tires_optimal' ||
    callout.category === 'track_limits' ||
    callout.category === 'engineer'
  ) {
    return 'engineer';
  }
  return 'coach';
}

/**
 * Stereo spatial panning (-1 left .. +1 right) for directional spotter awareness.
 */
export function inferSpatialPan(
  callout: Pick<CoachCallout, 'category' | 'message'>
): number {
  const msg = callout.message.toLowerCase();
  const isLeft = /\b(car left|still left|clear left|inside left|on your left|left side)\b/.test(msg);
  const isRight = /\b(car right|still right|clear right|inside right|on your right|right side)\b/.test(msg);

  if (isLeft && !isRight) return -0.78;
  if (isRight && !isLeft) return 0.78;
  return 0;
}

/**
 * Priority Audio Queue rank: higher numbers interrupt immediately and never defer.
 */
export function getRadioChannelPriority(
  category: CalloutCategory,
  severity: CalloutSeverity
): number {
  if (category === 'hazard') return 4;
  if (severity === 'urgent') return 4;
  if (category === 'racecraft' && severity === 'warning') return 4;
  if (category === 'track_limits') return 3;
  if (category === 'fuel' && severity === 'warning') return 3;
  if (severity === 'warning') return 2;
  if (
    category === 'braking' ||
    category === 'lockup' ||
    category === 'traction' ||
    category === 'pre_corner' ||
    category === 'brakes'
  ) {
    return 2;
  }
  return 1;
}

/**
 * Acoustic-masking earcon frequencies intentionally sit in 740Hz–1760Hz,
 * well above typical GT3/Hypercar cockpit drone (120–420Hz).
 */
export function getEarconProfile(kind: EarconKind): EarconProfile {
  switch (kind) {
    case 'hazard':
      return {
        kind,
        steps: [
          { freqHz: 1480, durationMs: 70, delayMs: 0, type: 'triangle', gain: 0.12 },
          { freqHz: 1180, durationMs: 70, delayMs: 90, type: 'triangle', gain: 0.12 },
          { freqHz: 1480, durationMs: 90, delayMs: 180, type: 'triangle', gain: 0.13 },
        ],
      };
    case 'spotter':
      return {
        kind,
        steps: [
          { freqHz: 1320, durationMs: 45, delayMs: 0, type: 'sine', gain: 0.1 },
          { freqHz: 1760, durationMs: 55, delayMs: 60, type: 'sine', gain: 0.09 },
        ],
      };
    case 'pit_confirm':
      return {
        kind,
        steps: [
          { freqHz: 880, durationMs: 65, delayMs: 0, type: 'sine', gain: 0.1 },
          { freqHz: 1318, durationMs: 95, delayMs: 75, type: 'sine', gain: 0.11 },
        ],
      };
    case 'warning':
      return {
        kind,
        steps: [
          { freqHz: 988, durationMs: 60, delayMs: 0, type: 'triangle', gain: 0.085 },
          { freqHz: 784, durationMs: 75, delayMs: 80, type: 'triangle', gain: 0.08 },
        ],
      };
    case 'coaching':
      return {
        kind,
        steps: [{ freqHz: 1046, durationMs: 55, delayMs: 0, type: 'sine', gain: 0.065 }],
      };
    case 'info':
    default:
      return {
        kind: 'info',
        steps: [{ freqHz: 740, durationMs: 45, delayMs: 0, type: 'sine', gain: 0.05 }],
      };
  }
}

export function inferEarconKind(
  callout: Pick<CoachCallout, 'category' | 'severity' | 'message'>
): EarconKind {
  if (callout.category === 'hazard') return 'hazard';
  if (inferSpatialPan(callout) !== 0) return 'spotter';
  if (callout.severity === 'urgent' || callout.severity === 'warning') return 'warning';
  if (
    callout.category === 'braking' ||
    callout.category === 'lockup' ||
    callout.category === 'traction' ||
    callout.category === 'pre_corner'
  ) {
    return 'coaching';
  }
  return 'info';
}

/**
 * 12-LED GT3 / Hypercar shift lights bar.
 * Lights illuminate from 72% -> 96% of max RPM; >= 95.5% triggers shift flash.
 */
export function computeShiftLights(
  rpm: number,
  maxRpm: number,
  pitLimiterActive = false,
  ledCount = 12
): ShiftLightsState {
  const safeMax = Math.max(1000, maxRpm || 8500);
  const rpmPct = clamp(rpm / safeMax, 0, 1);

  if (pitLimiterActive) {
    return {
      leds: Array.from({ length: ledCount }, (_, index) => ({
        index,
        zone: 'amber',
        lit: index % 2 === 0,
      })),
      rpmPct,
      isShiftFlash: false,
      isPitLimiter: true,
      activeCount: Math.ceil(ledCount / 2),
    };
  }

  const startThreshold = 0.72;
  const fullThreshold = 0.96;
  const norm = clamp((rpmPct - startThreshold) / (fullThreshold - startThreshold), 0, 1);
  const activeCount = rpmPct < startThreshold ? 0 : Math.min(ledCount, Math.ceil(norm * ledCount));
  const isShiftFlash = rpmPct >= 0.955;

  const leds: ShiftLightLed[] = Array.from({ length: ledCount }, (_, index) => {
    const ratio = (index + 1) / ledCount;
    const zone: ShiftLightLed['zone'] =
      ratio <= 0.34 ? 'green' : ratio <= 0.67 ? 'amber' : ratio <= 0.9 ? 'red' : 'blue';
    return {
      index,
      zone,
      lit: index < activeCount,
    };
  });

  return {
    leds,
    rpmPct,
    isShiftFlash,
    isPitLimiter: false,
    activeCount,
  };
}

/**
 * Computes mini-sector delta colors for the Circuit Sync SVG track map.
 */
export function computeMiniSectorSegments(
  lapFrames: Pick<TelemetryFrame, 'lapDistPct' | 'deltaSec'>[],
  segmentCount = 24
): MiniSectorSegment[] {
  const safeCount = Math.max(6, Math.min(48, Math.round(segmentCount)));
  if (!lapFrames || lapFrames.length < 4) {
    return Array.from({ length: safeCount }, (_, index) => ({
      index,
      startPct: index / safeCount,
      endPct: (index + 1) / safeCount,
      deltaSec: 0,
      status: 'neutral',
    }));
  }

  const sorted = [...lapFrames].sort((a, b) => a.lapDistPct - b.lapDistPct);
  const segments: MiniSectorSegment[] = [];
  let prevBoundaryDelta = sorted[0].deltaSec;

  for (let i = 0; i < safeCount; i++) {
    const startPct = i / safeCount;
    const endPct = (i + 1) / safeCount;
    const bucket = sorted.filter((f) => f.lapDistPct >= startPct && f.lapDistPct < endPct);
    const endDelta = bucket.length > 0 ? bucket[bucket.length - 1].deltaSec : prevBoundaryDelta;
    const segDelta = Number((endDelta - prevBoundaryDelta).toFixed(3));
    prevBoundaryDelta = endDelta;

    let status: MiniSectorStatus = 'neutral';
    if (segDelta <= -0.025) status = 'faster';
    else if (segDelta >= 0.08) status = 'big_loss';
    else if (segDelta >= 0.025) status = 'slower';

    segments.push({
      index: i,
      startPct,
      endPct,
      deltaSec: segDelta,
      status,
    });
  }
  return segments;
}

/**
 * 3-bar Braking-Phase Scorecard for a selected corner:
 * Initial Hit, Trail Decay, and Release Smoothness (0..100).
 */
export function computeBrakingPhaseScore(corner: CornerComparison): BrakingPhaseScore {
  const absDeltaM = Math.abs(corner.brakingDeltaMeters ?? 0);
  const lossPenalty = Math.max(0, corner.timeLostSec ?? 0);

  const initialHitPct = Math.round(clamp(100 - absDeltaM * 2.2 - lossPenalty * 14, 28, 100));
  const trailDecayPct = Math.round(
    clamp(
      (corner.trailBrakingScore ?? 72) * 0.72 +
        clamp(100 - Math.abs(corner.minApexSpeedDeltaKmh ?? 0) * 3.1, 20, 100) * 0.28,
      26,
      100
    )
  );
  const releaseSmoothPct = Math.round(
    clamp(100 - Math.abs(corner.exitSpeedDeltaKmh ?? 0) * 3.0 - lossPenalty * 12, 30, 100)
  );

  const overallPct = Math.round((initialHitPct + trailDecayPct + releaseSmoothPct) / 3);

  let headline = 'Strong trail-brake balance through the apex.';
  const lowest = Math.min(initialHitPct, trailDecayPct, releaseSmoothPct);
  if (overallPct >= 88 && lowest >= 85) {
    headline = 'Reference-grade brake profile on all three phases.';
  } else if (lowest === initialHitPct) {
    headline =
      corner.brakingDeltaMeters > 4
        ? 'Braking too late — tighten initial hit earlier.'
        : corner.brakingDeltaMeters < -4
          ? 'Braking too early — commit closer to the marker.'
          : 'Build initial brake pressure faster at turn-in.';
  } else if (lowest === trailDecayPct) {
    headline = 'Bleed brake pressure slightly smoother toward the apex.';
  } else {
    headline = 'Release the last 10% of brake earlier to unlock exit speed.';
  }

  return {
    initialHitPct,
    trailDecayPct,
    releaseSmoothPct,
    overallPct,
    headline,
  };
}

/**
 * Computes stint tire degradation and lap-time progression series with automatic cliff detection.
 * Reads average tire wear from each lap's recorded telemetry frames when available.
 */
export function buildStintDegradationSeries(
  laps: Array<
    Pick<LapRecord, 'lapNumber' | 'lapTimeSec'> & {
      frames?: Pick<TelemetryFrame, 'tireWearPct'>[];
      avgTireWearPct?: number;
    }
  >
): StintDegradationSeries | null {
  const valid = laps
    .filter((l) => Number.isFinite(l.lapTimeSec) && l.lapTimeSec > 10 && l.lapTimeSec < 900)
    .sort((a, b) => a.lapNumber - b.lapNumber);
  if (valid.length === 0) return null;

  const getWear = (lap: (typeof valid)[number]): number | null => {
    if (typeof lap.avgTireWearPct === 'number' && Number.isFinite(lap.avgTireWearPct)) {
      return clamp(lap.avgTireWearPct, 0, 100);
    }
    const frames = lap.frames;
    if (frames && frames.length > 0) {
      const sample = frames[frames.length - 1];
      if (sample?.tireWearPct) {
        const avg =
          (sample.tireWearPct.fl +
            sample.tireWearPct.fr +
            sample.tireWearPct.rl +
            sample.tireWearPct.rr) /
          4;
        if (Number.isFinite(avg) && avg > 0) return clamp(avg, 0, 100);
      }
    }
    return null;
  };

  const bestLapSec = Math.min(...valid.map((l) => l.lapTimeSec));
  const slowestLapSec = Math.max(...valid.map((l) => l.lapTimeSec));

  let cliffLapNumber: number | null = null;
  const points: StintDegradationPoint[] = valid.map((lap, idx) => {
    const measured = getWear(lap);
    const avgWear = measured !== null ? Number(measured.toFixed(1)) : null;
    const deltaFromBestSec = Number((lap.lapTimeSec - bestLapSec).toFixed(3));
    const prev = idx > 0 ? valid[idx - 1] : null;
    const isCliff =
      cliffLapNumber === null &&
      idx >= 2 &&
      ((prev !== null &&
        lap.lapTimeSec - prev.lapTimeSec >= 0.75 &&
        (avgWear === null || avgWear <= 78)) ||
        (avgWear !== null && avgWear <= 52));
    if (isCliff) cliffLapNumber = lap.lapNumber;
    return {
      lapNumber: lap.lapNumber,
      lapTimeSec: lap.lapTimeSec,
      avgTireWearPct: avgWear,
      deltaFromBestSec,
      isCliff,
    };
  });

  const wearPoints = points.filter((p): p is StintDegradationPoint & { avgTireWearPct: number } => p.avgTireWearPct !== null);
  const hasMeasuredWear = wearPoints.length > 0;
  const wearDropPerLapPct =
    wearPoints.length > 1
      ? Number(
          Math.max(
            0,
            (wearPoints[0].avgTireWearPct - wearPoints[wearPoints.length - 1].avgTireWearPct) /
              Math.max(1, wearPoints[wearPoints.length - 1].lapNumber - wearPoints[0].lapNumber)
          ).toFixed(2)
        )
      : null;

  const lapSpan = Math.max(1, points.length - 1);
  const first = points[0];
  const last = points[points.length - 1];
  const paceDropPerLapSec =
    points.length > 1
      ? Number(((last.lapTimeSec - first.lapTimeSec) / lapSpan).toFixed(3))
      : 0;

  return {
    points,
    bestLapSec,
    slowestLapSec,
    cliffLapNumber,
    wearDropPerLapPct,
    paceDropPerLapSec,
    hasMeasuredWear,
  };
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/**
 * Generates an RFC-4180 CSV export of telemetry samples for MoTeC / Excel / Garage 61 inspection.
 */
export function buildLapTelemetryCsv(frames: TelemetryFrame[], lapLabel = 'lap'): string {
  const headers = [
    'lap_label',
    'lap_number',
    'lap_dist_pct',
    'speed_kmh',
    'rpm',
    'gear',
    'throttle_pct',
    'brake_pct',
    'steering_rad',
    'delta_sec',
    'fuel_liters',
    'tire_fl_c',
    'tire_fr_c',
    'tire_rl_c',
    'tire_rr_c',
    'brake_fl_c',
    'brake_fr_c',
    'tire_fl_wear_pct',
    'tire_fr_wear_pct',
    'tire_rl_wear_pct',
    'tire_rr_wear_pct',
    'lat_g',
    'long_g',
    'tc_active',
    'abs_active',
  ];

  const rows = [headers.join(',')];
  for (const f of frames) {
    rows.push(
      [
        lapLabel,
        f.lapNumber,
        f.lapDistPct.toFixed(4),
        Math.round(f.speedKmh),
        Math.round(f.rpm),
        f.gear,
        (f.throttle * 100).toFixed(1),
        (f.brake * 100).toFixed(1),
        f.steeringRad.toFixed(4),
        f.deltaSec.toFixed(3),
        f.fuelLiters.toFixed(2),
        f.tireTempC.fl.toFixed(1),
        f.tireTempC.fr.toFixed(1),
        f.tireTempC.rl.toFixed(1),
        f.tireTempC.rr.toFixed(1),
        f.brakeTempC.fl.toFixed(0),
        f.brakeTempC.fr.toFixed(0),
        f.tireWearPct.fl.toFixed(1),
        f.tireWearPct.fr.toFixed(1),
        f.tireWearPct.rl.toFixed(1),
        f.tireWearPct.rr.toFixed(1),
        f.latG.toFixed(2),
        f.longG.toFixed(2),
        f.tcActive ? 1 : 0,
        f.absActive ? 1 : 0,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return rows.join('\r\n');
}
