import type { CornerDefinition, ReferenceSample, TelemetryFrame } from '../types/telemetry';

export interface ZoomDomain {
  minPct: number;
  maxPct: number;
  spanPct: number;
  isZoomed: boolean;
}

export const FULL_LAP_DOMAIN: ZoomDomain = {
  minPct: 0,
  maxPct: 1,
  spanPct: 1,
  isZoomed: false,
};

export interface DeltaTracePoint {
  pct: number;
  deltaSec: number;
}

export interface DeltaTraceSeries {
  points: DeltaTracePoint[];
  maxAbsDeltaSec: number;
}

/**
 * Computes a padded normalized distance domain [minPct, maxPct] around a corner
 * for MoTeC/VRS-style Corner Zoom inspection.
 */
export function computeCornerZoomDomain(
  corner: CornerDefinition | null | undefined,
  paddingPct = 0.035,
  minSpanPct = 0.08
): ZoomDomain {
  if (!corner) return FULL_LAP_DOMAIN;

  let minPct: number;
  let maxPct: number;

  if (corner.exitPct < corner.startPct) {
    // Corner wraps across S/F line; focus on entry-to-S/F window cleanly.
    minPct = Math.max(0, corner.startPct - paddingPct);
    maxPct = 1;
  } else {
    minPct = Math.max(0, corner.startPct - paddingPct);
    maxPct = Math.min(1, corner.exitPct + paddingPct);
  }

  let span = maxPct - minPct;
  if (span < minSpanPct) {
    const extra = (minSpanPct - span) / 2;
    minPct = Math.max(0, minPct - extra);
    maxPct = Math.min(1, maxPct + extra);
    span = maxPct - minPct;
    if (span < minSpanPct) {
      if (minPct === 0) {
        maxPct = Math.min(1, minSpanPct);
      } else if (maxPct === 1) {
        minPct = Math.max(0, 1 - minSpanPct);
      }
      span = maxPct - minPct;
    }
  }

  return {
    minPct,
    maxPct,
    spanPct: Math.max(0.01, span),
    isZoomed: true,
  };
}

export function projectPctToSvgX(pct: number, domain: ZoomDomain, width: number): number {
  return ((pct - domain.minPct) / Math.max(0.0001, domain.spanPct)) * width;
}

export function svgRatioToPct(ratio01: number, domain: ZoomDomain): number {
  const clamped = Math.max(0, Math.min(1, ratio01));
  return Math.max(0, Math.min(1, domain.minPct + clamped * domain.spanPct));
}

export function sampleReferencePedalAtPct(
  refSamples: ReferenceSample[],
  lapDistPct: number
): { throttle: number; brake: number; speedKmh: number } {
  if (refSamples.length === 0) {
    return { throttle: 0, brake: 0, speedKmh: 0 };
  }
  const pct = Math.max(0, Math.min(1, lapDistPct));
  const scaledIdx = pct * (refSamples.length - 1);
  const lo = Math.floor(scaledIdx);
  const hi = Math.min(refSamples.length - 1, lo + 1);
  const t = scaledIdx - lo;
  const a = refSamples[lo];
  const b = refSamples[hi];
  return {
    throttle: a.throttle + (b.throttle - a.throttle) * t,
    brake: a.brake + (b.brake - a.brake) * t,
    speedKmh: a.speedKmh + (b.speedKmh - a.speedKmh) * t,
  };
}

export function findNearestIndexByPct(
  items: ReadonlyArray<{ lapDistPct?: number; pct?: number }>,
  targetPct: number
): number {
  if (items.length === 0) return -1;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < items.length; i += 1) {
    const p = items[i].lapDistPct ?? items[i].pct ?? 0;
    const d = Math.abs(p - targetPct);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Produces an aligned MoTeC-style Delta-T (time gain/loss in seconds) trace.
 * Uses recorded frame.deltaSec when populated, or integrates speed delta vs reference.
 */
export function computeDeltaTraceSeries(
  frames: TelemetryFrame[],
  refSamples: ReferenceSample[],
  trackLengthKm: number
): DeltaTraceSeries {
  if (frames.length === 0) {
    return { points: [], maxAbsDeltaSec: 0.5 };
  }

  let minRaw = Infinity;
  let maxRaw = -Infinity;
  for (const f of frames) {
    if (f.deltaSec < minRaw) minRaw = f.deltaSec;
    if (f.deltaSec > maxRaw) maxRaw = f.deltaSec;
  }

  const hasLiveDelta = Number.isFinite(minRaw) && Number.isFinite(maxRaw) && maxRaw - minRaw > 0.02;

  const points: DeltaTracePoint[] = [];
  if (hasLiveDelta) {
    for (const f of frames) {
      points.push({
        pct: f.lapDistPct,
        deltaSec: Math.max(-4.5, Math.min(4.5, f.deltaSec)),
      });
    }
  } else {
    const trackLenM = Math.max(500, trackLengthKm * 1000);
    let cumulative = 0;
    for (let i = 0; i < frames.length; i += 1) {
      const f = frames[i];
      if (i > 0) {
        const prev = frames[i - 1];
        const dPct = Math.max(0, f.lapDistPct - prev.lapDistPct);
        const dsM = dPct * trackLenM;
        const refMid = sampleReferencePedalAtPct(refSamples, (f.lapDistPct + prev.lapDistPct) / 2);
        const userMs = Math.max(8, ((f.speedKmh + prev.speedKmh) / 2) / 3.6);
        const refMs = Math.max(8, refMid.speedKmh / 3.6);
        cumulative += dsM / userMs - dsM / refMs;
      }
      points.push({
        pct: f.lapDistPct,
        deltaSec: Math.max(-4.5, Math.min(4.5, cumulative)),
      });
    }
  }

  let maxAbs = 0.35;
  for (const pt of points) {
    const abs = Math.abs(pt.deltaSec);
    if (abs > maxAbs) maxAbs = abs;
  }

  return {
    points,
    maxAbsDeltaSec: Math.min(4.5, Math.ceil(maxAbs * 10) / 10),
  };
}

/**
 * Converts recorded TelemetryFrame samples from any driven lap into a ReferenceSample[] curve
 * so Telemetry Lab can perform true A/B lap comparisons (Session Best / Session Lap N vs Current).
 */
export function lapFramesToReferenceSamples(frames: TelemetryFrame[]): ReferenceSample[] {
  if (!Array.isArray(frames) || frames.length === 0) return [];
  const sorted = [...frames].sort((a, b) => a.lapDistPct - b.lapDistPct);
  const out: ReferenceSample[] = [];
  let lastPct = -1;
  for (const f of sorted) {
    const pct = Math.max(0, Math.min(1, f.lapDistPct));
    if (pct - lastPct < 0.002 && out.length > 0 && pct < 0.995) continue;
    lastPct = pct;
    out.push({
      pct,
      speedKmh: f.speedKmh,
      throttle: f.throttle,
      brake: f.brake,
      steeringRad: f.steeringRad,
      gear: f.gear,
      rpm: f.rpm,
    });
  }
  return out;
}

export interface LiveStreamSamplePoint {
  index: number;
  xNorm: number;
  lapDistPct: number;
  speedKmh: number;
  refSpeedKmh: number;
  deltaSec: number;
  throttle: number;
  brake: number;
  refThrottle: number;
  refBrake: number;
  steeringDeg: number;
  latG: number;
  longG: number;
  frontWheelSlip: number;
  rearWheelSlip: number;
  gear: number;
  rpm: number;
}

export interface LiveStreamWindowSeries {
  points: LiveStreamSamplePoint[];
  maxAbsDeltaSec: number;
  pedalOverlapPct: number;
  avgSpeedKmh: number;
  peakSpeedKmh: number;
  peakLatG: number;
  peakBrakeG: number;
}

/**
 * Transforms a chronological rolling buffer of live TelemetryFrame packets into aligned
 * MoTeC-style rolling scope series + window statistics for Real-Time Telemetry display.
 */
export function buildLiveStreamSeries(
  liveFrames: TelemetryFrame[],
  refSamples: ReferenceSample[],
  maxPoints = 120
): LiveStreamWindowSeries {
  if (!Array.isArray(liveFrames) || liveFrames.length === 0) {
    return {
      points: [],
      maxAbsDeltaSec: 0.5,
      pedalOverlapPct: 0,
      avgSpeedKmh: 0,
      peakSpeedKmh: 0,
      peakLatG: 0,
      peakBrakeG: 0,
    };
  }

  const sliced = liveFrames.slice(-Math.max(1, maxPoints));
  const count = sliced.length;
  let overlapCount = 0;
  let sumSpeed = 0;
  let peakSpeedKmh = 0;
  let peakLatG = 0;
  let peakBrakeG = 0;
  let maxAbsDelta = 0.35;

  const points: LiveStreamSamplePoint[] = sliced.map((f, index) => {
    const xNorm = count === 1 ? 1 : index / (count - 1);
    const ref = sampleReferencePedalAtPct(refSamples, f.lapDistPct);
    const clampedDelta = Math.max(-4.5, Math.min(4.5, f.deltaSec));
    if (f.throttle > 0.08 && f.brake > 0.08) overlapCount += 1;
    sumSpeed += f.speedKmh;
    if (f.speedKmh > peakSpeedKmh) peakSpeedKmh = f.speedKmh;
    if (Math.abs(f.latG) > peakLatG) peakLatG = Math.abs(f.latG);
    if (f.longG < 0 && Math.abs(f.longG) > peakBrakeG) peakBrakeG = Math.abs(f.longG);
    if (Math.abs(clampedDelta) > maxAbsDelta) maxAbsDelta = Math.abs(clampedDelta);

    return {
      index,
      xNorm,
      lapDistPct: f.lapDistPct,
      speedKmh: f.speedKmh,
      refSpeedKmh: ref.speedKmh,
      deltaSec: clampedDelta,
      throttle: f.throttle,
      brake: f.brake,
      refThrottle: ref.throttle,
      refBrake: ref.brake,
      steeringDeg: Math.round(f.steeringRad * 57.2958 * 10) / 10,
      latG: f.latG,
      longG: f.longG,
      frontWheelSlip: f.frontWheelSlip,
      rearWheelSlip: f.rearWheelSlip,
      gear: f.gear,
      rpm: f.rpm,
    };
  });

  return {
    points,
    maxAbsDeltaSec: Math.min(4.5, Math.ceil(maxAbsDelta * 10) / 10),
    pedalOverlapPct: Math.round((overlapCount / count) * 1000) / 10,
    avgSpeedKmh: Math.round(sumSpeed / count),
    peakSpeedKmh: Math.round(peakSpeedKmh),
    peakLatG: Math.round(peakLatG * 100) / 100,
    peakBrakeG: Math.round(peakBrakeG * 100) / 100,
  };
}

