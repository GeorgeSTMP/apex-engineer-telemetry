import type {
  CarClass,
  CarProfile,
  OpponentCar,
  PitStrategyPlan,
  TelemetryFrame,
  TrackProfile,
} from '../types/telemetry.ts';

export type TireCornerKey = 'fl' | 'fr' | 'rl' | 'rr';

export type ImoDiagnosis =
  | 'optimal'
  | 'hot_inside'
  | 'hot_outside'
  | 'overinflated'
  | 'underinflated'
  | 'unavailable';

export interface ImoWheelDiagnostic {
  corner: TireCornerKey;
  label: string;
  innerC: number | null;
  centerC: number | null;
  outerC: number | null;
  spreadIO: number | null; // Inner - Outer (+ means hotter inside)
  crownDelta: number | null; // Center - avg(I,O) (+ means overinflated crown)
  diagnosis: ImoDiagnosis;
  recommendation: string;
}

export interface WetCrossoverStatus {
  wetnessPct: number;
  rainIntensityPct: number;
  trend: 'wetting' | 'drying' | 'steady';
  call: 'stay' | 'box_wets' | 'box_slicks';
  headline: string;
  wetLineTip: string;
}

export interface LiftAndCoastPlan {
  limitingFactor: 'virtual_energy' | 'fuel' | 'tires' | 'none';
  deficitLaps: number;
  liftMetersPerZone: number;
  headline: string;
}

export interface PitRejoinPrediction {
  rejoinPct: number;
  rejoinZoneLabel: string;
  trafficAheadGapSec: number | null;
  trafficBehindGapSec: number | null;
  inCleanAir: boolean;
  summary: string;
}

export interface DamageZoneStatus {
  id: 'front_wing' | 'rear_wing' | 'suspension' | 'body' | 'tires';
  label: string;
  integrityPct: number;
  severity: 'ok' | 'minor' | 'critical';
}

export interface DamageRepairEstimate {
  hasDamage: boolean;
  totalRepairSec: number;
  headline: string;
  zones: DamageZoneStatus[];
}

export interface UndersteerPoint {
  lapDistPct: number;
  indexDeg: number; // + = understeer, - = oversteer
  state: 'neutral' | 'understeer' | 'oversteer';
}

export interface SteeringHistogramBucket {
  minDeg: number;
  maxDeg: number;
  centerDeg: number;
  pctOfLap: number;
}

export interface SteeringHistogramResult {
  buckets: SteeringHistogramBucket[];
  leftPct: number;
  rightPct: number;
  peakAbsDeg: number;
  asymmetryNote: string;
}

export interface FuelCorrectedLap {
  lapNumber: number;
  rawLapTimeSec: number;
  fuelCorrectedLapTimeSec: number;
  fuelAdjustmentSec: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapPct(pct: number): number {
  return ((pct % 1) + 1) % 1;
}

/**
 * Analyzes real Inner/Center/Outer tire surface temperatures to diagnose camber & PSI.
 * Never fabricates temperatures when the sim does not stream IMO data.
 */
export function computeImoTireDiagnostics(
  frame: Pick<TelemetryFrame, 'tireTempICO' | 'tireTempC'>
): ImoWheelDiagnostic[] {
  const labels: Record<TireCornerKey, string> = {
    fl: 'FL',
    fr: 'FR',
    rl: 'RL',
    rr: 'RR',
  };

  return (['fl', 'fr', 'rl', 'rr'] as TireCornerKey[]).map((corner) => {
    const ico = frame.tireTempICO?.[corner];
    if (!ico || ico.some((t) => !Number.isFinite(t))) {
      return {
        corner,
        label: labels[corner],
        innerC: null,
        centerC: null,
        outerC: null,
        spreadIO: null,
        crownDelta: null,
        diagnosis: 'unavailable',
        recommendation: 'Connect shared memory for live I/C/O camber & PSI readouts.',
      };
    }

    const [innerC, centerC, outerC] = ico;
    const spreadIO = Number((innerC - outerC).toFixed(1));
    const edgeAvg = (innerC + outerC) / 2;
    const crownDelta = Number((centerC - edgeAvg).toFixed(1));

    let diagnosis: ImoDiagnosis = 'optimal';
    let recommendation = 'Balanced contact patch — keep camber & cold PSI.';

    if (Math.abs(crownDelta) >= 4.5) {
      if (crownDelta > 0) {
        diagnosis = 'overinflated';
        recommendation = 'Center running hot — drop cold PSI by 0.2–0.4.';
      } else {
        diagnosis = 'underinflated';
        recommendation = 'Shoulders running hot — raise cold PSI by 0.2–0.4.';
      }
    } else if (spreadIO >= 9) {
      diagnosis = 'hot_inside';
      recommendation = 'Inside edge overheating — reduce negative camber by 0.2°.';
    } else if (spreadIO <= -4) {
      diagnosis = 'hot_outside';
      recommendation = 'Outside edge overheating — add negative camber by 0.2°.';
    }

    return {
      corner,
      label: labels[corner],
      innerC: Number(innerC.toFixed(1)),
      centerC: Number(centerC.toFixed(1)),
      outerC: Number(outerC.toFixed(1)),
      spreadIO,
      crownDelta,
      diagnosis,
      recommendation,
    };
  });
}

/**
 * Computes wet/dry track trend and tire crossover recommendation for LMU/endurance racing.
 */
export function computeWetCrossoverStatus(
  samples: Array<Pick<TelemetryFrame, 'trackWetnessPct' | 'rainIntensityPct'>>,
  currentCompound: 'Soft' | 'Medium' | 'Hard' | 'Wet'
): WetCrossoverStatus {
  const latest = samples[samples.length - 1];
  const earliest = samples[0];
  const wetnessPct = Math.round(clamp(latest?.trackWetnessPct ?? 0, 0, 100));
  const rainIntensityPct = Math.round(clamp(latest?.rainIntensityPct ?? 0, 0, 100));
  const startWet = earliest?.trackWetnessPct ?? wetnessPct;
  const delta = wetnessPct - startWet;

  const trend: WetCrossoverStatus['trend'] =
    delta >= 3 ? 'wetting' : delta <= -3 ? 'drying' : 'steady';

  let call: WetCrossoverStatus['call'] = 'stay';
  let headline = 'Dry track — slicks optimal.';
  let wetLineTip = 'Standard rubbered line offers maximum grip.';

  if (currentCompound !== 'Wet' && (wetnessPct >= 30 || (wetnessPct >= 18 && trend === 'wetting') || rainIntensityPct >= 35)) {
    call = 'box_wets';
    headline = `Crossover (${wetnessPct}% wet) — prepare to box for Wets.`;
    wetLineTip = 'Avoid dark rubber under braking; shift half a car-width off-line.';
  } else if (currentCompound === 'Wet' && wetnessPct <= 18 && rainIntensityPct < 10) {
    call = 'box_slicks';
    headline = `Track drying (${wetnessPct}% wet) — slick crossover window open.`;
    wetLineTip = 'Cool wet tires on damp patches off-line until you pit.';
  } else if (wetnessPct >= 12 || rainIntensityPct >= 12) {
    headline =
      currentCompound === 'Wet'
        ? `Wet conditions (${wetnessPct}%) — stay on Wets.`
        : `Damp track (${wetnessPct}%) — monitor slick grip closely.`;
    wetLineTip = 'Smooth brake ramp-up and stay clear of painted kerbs.';
  }

  return { wetnessPct, rainIntensityPct, trend, call, headline, wetLineTip };
}

/**
 * Computes Virtual Energy vs Fuel limiting factor and recommended lift-and-coast meters
 * when a driver is projected short of the flag or next scheduled stop.
 */
export function computeLiftAndCoastPlan(
  pitStrategy: Pick<
    PitStrategyPlan,
    | 'raceLengthLaps'
    | 'currentLap'
    | 'lapsOfFuelLeft'
    | 'lapsOfVeLeft'
    | 'stintLimitingFactor'
    | 'pitNeededThisRace'
  >,
  track: Pick<TrackProfile, 'corners'>
): LiftAndCoastPlan {
  const remainingLaps = Math.max(1, pitStrategy.raceLengthLaps - pitStrategy.currentLap + 1);
  const fuelMargin = pitStrategy.lapsOfFuelLeft - remainingLaps;
  const veMargin =
    typeof pitStrategy.lapsOfVeLeft === 'number'
      ? pitStrategy.lapsOfVeLeft - remainingLaps
      : null;

  const isVeLimited =
    pitStrategy.stintLimitingFactor === 'virtual_energy' ||
    (veMargin !== null && veMargin < fuelMargin);

  const worstMargin = isVeLimited && veMargin !== null ? veMargin : fuelMargin;
  const heavyZones = Math.max(
    1,
    track.corners.filter((c) => c.targetBrakePressure >= 0.7).length
  );

  if (worstMargin >= 0.35) {
    return {
      limitingFactor: isVeLimited ? 'virtual_energy' : 'fuel',
      deficitLaps: 0,
      liftMetersPerZone: 0,
      headline: isVeLimited
        ? `VE safe (+${worstMargin.toFixed(1)} laps) — full deployment.`
        : `Fuel safe (+${worstMargin.toFixed(1)} laps) — push pace.`,
    };
  }

  const deficitLaps = Number(Math.max(0.1, Math.abs(worstMargin)).toFixed(1));
  const liftMetersPerZone = Math.round(clamp((deficitLaps / remainingLaps) * 520 / Math.sqrt(heavyZones), 25, 160));

  return {
    limitingFactor: isVeLimited ? 'virtual_energy' : 'fuel',
    deficitLaps,
    liftMetersPerZone,
    headline: isVeLimited
      ? `Lift ~${liftMetersPerZone}m before heavy stops to recover ${deficitLaps} laps of VE.`
      : `Lift ~${liftMetersPerZone}m before heavy stops to save ${deficitLaps} laps of fuel.`,
  };
}

/**
 * Predicts where on circuit the player rejoins after pitLaneLossSec and nearest traffic gaps.
 */
export function computePitRejoinPrediction(
  frame: Pick<TelemetryFrame, 'lapDistPct' | 'speedKmh'>,
  opponents: OpponentCar[],
  track: Pick<TrackProfile, 'lengthKm' | 'referenceLapTimeSec' | 'corners'>,
  pitLaneLossSec: number
): PitRejoinPrediction {
  const safeRefLap = Math.max(35, track.referenceLapTimeSec || 95);
  const effectiveLossSec = Math.max(10, pitLaneLossSec || 32);
  const avgSpeedMs = (Math.max(1, track.lengthKm || 5.4) * 1000) / safeRefLap;
  const lapPctBack = effectiveLossSec / safeRefLap;
  const rejoinPct = wrapPct(frame.lapDistPct - lapPctBack);

  const nearbyCorner = track.corners
    .map((c) => {
      let diff = Math.abs(c.apexPct - rejoinPct);
      if (diff > 0.5) diff = 1 - diff;
      return { corner: c, diff };
    })
    .sort((a, b) => a.diff - b.diff)[0];

  const rejoinZoneLabel = nearbyCorner
    ? `Near T${nearbyCorner.corner.number} (${nearbyCorner.corner.name})`
    : `S${rejoinPct < 1 / 3 ? 1 : rejoinPct < 2 / 3 ? 2 : 3}`;

  const activeOpps = opponents.filter((o) => !o.inPits);
  const aheadGaps: number[] = [];
  const behindGaps: number[] = [];

  for (const opp of activeOpps) {
    let diffPct = opp.lapDistPct - rejoinPct;
    if (diffPct > 0.5) diffPct -= 1;
    if (diffPct < -0.5) diffPct += 1;
    const gapSec = (diffPct * (track.lengthKm * 1000)) / avgSpeedMs;
    if (gapSec >= 0) aheadGaps.push(gapSec);
    else behindGaps.push(Math.abs(gapSec));
  }

  const trafficAheadGapSec =
    aheadGaps.length > 0 ? Number(Math.min(...aheadGaps).toFixed(1)) : null;
  const trafficBehindGapSec =
    behindGaps.length > 0 ? Number(Math.min(...behindGaps).toFixed(1)) : null;
  const inCleanAir =
    (trafficAheadGapSec === null || trafficAheadGapSec >= 2.5) &&
    (trafficBehindGapSec === null || trafficBehindGapSec >= 2.5);

  const summary = inCleanAir
    ? `Clean air rejoin ${rejoinZoneLabel}.`
    : `Traffic near rejoin (${trafficBehindGapSec !== null ? `-${trafficBehindGapSec}s` : '—'} / ${trafficAheadGapSec !== null ? `+${trafficAheadGapSec}s` : '—'}).`;

  return {
    rejoinPct,
    rejoinZoneLabel,
    trafficAheadGapSec,
    trafficBehindGapSec,
    inCleanAir,
    summary,
  };
}

/**
 * Estimates structural damage zones and pit repair time strictly from reported telemetry flags.
 */
export function computeDamageRepairEstimate(
  frame: Pick<TelemetryFrame, 'flatTire' | 'wheelDetached' | 'damageZones' | 'tireWearPct'>
): DamageRepairEstimate {
  const minWear = Math.min(
    frame.tireWearPct.fl,
    frame.tireWearPct.fr,
    frame.tireWearPct.rl,
    frame.tireWearPct.rr
  );
  const dz = frame.damageZones;
  const zones: DamageZoneStatus[] = [
    {
      id: 'front_wing',
      label: 'Front Wing',
      integrityPct: dz ? dz.frontWingPct : 100,
      severity: !dz || dz.frontWingPct >= 95 ? 'ok' : dz.frontWingPct >= 70 ? 'minor' : 'critical',
    },
    {
      id: 'rear_wing',
      label: 'Rear Wing',
      integrityPct: dz ? dz.rearWingPct : 100,
      severity: !dz || dz.rearWingPct >= 95 ? 'ok' : dz.rearWingPct >= 70 ? 'minor' : 'critical',
    },
    {
      id: 'suspension',
      label: 'Suspension',
      integrityPct: frame.wheelDetached ? 0 : dz ? dz.suspensionPct : 100,
      severity:
        frame.wheelDetached || (dz && dz.suspensionPct < 70)
          ? 'critical'
          : dz && dz.suspensionPct < 95
            ? 'minor'
            : 'ok',
    },
    {
      id: 'body',
      label: 'Floor / Body',
      integrityPct: dz ? dz.bodyPct : 100,
      severity: !dz || dz.bodyPct >= 95 ? 'ok' : dz.bodyPct >= 70 ? 'minor' : 'critical',
    },
    {
      id: 'tires',
      label: 'Tires',
      integrityPct: frame.flatTire ? 0 : Math.round(minWear),
      severity: frame.flatTire || minWear < 35 ? 'critical' : minWear < 60 ? 'minor' : 'ok',
    },
  ];

  let totalRepairSec = 0;
  for (const z of zones) {
    if (z.id === 'tires') {
      if (frame.flatTire) totalRepairSec += 18;
    } else if (z.integrityPct < 95) {
      totalRepairSec += Math.round((100 - z.integrityPct) * (z.id === 'suspension' ? 0.9 : 0.45));
    }
  }
  if (frame.wheelDetached) totalRepairSec = Math.max(totalRepairSec, 65);

  const hasDamage = zones.some((z) => z.severity !== 'ok' && (z.id !== 'tires' || frame.flatTire));
  const headline = frame.wheelDetached
    ? `Wheel detached — tow / ~${totalRepairSec}s repairs`
    : frame.flatTire
      ? `Puncture detected — box immediately (~${totalRepairSec}s)`
      : hasDamage
        ? `Damage detected — est. ~${totalRepairSec}s repair`
        : 'All systems intact — no repair needed';

  return { hasDamage, totalRepairSec, headline, zones };
}

/**
 * MoTeC-style Understeer / Oversteer math channel:
 * compares expected Ackermann + lateral-G steering angle against actual steering input.
 */
export function computeUndersteerOversteerSeries(
  frames: Array<Pick<TelemetryFrame, 'lapDistPct' | 'speedKmh' | 'latG' | 'steeringRad'>>,
  wheelbaseM = 2.75
): UndersteerPoint[] {
  return frames.map((f) => {
    const speedMs = Math.max(10, f.speedKmh / 3.6);
    const accelLat = f.latG * 9.80665;
    // Small-angle bicycle model expected wheel angle (rad)
    const expectedWheelRad = (wheelbaseM * accelLat) / (speedMs * speedMs);
    const steerRatio = 12; // typical GT3/Prototype steering ratio
    const expectedDeg = expectedWheelRad * steerRatio * (180 / Math.PI);
    const actualDeg = f.steeringRad * steerRatio * (180 / Math.PI);

    // Positive = more steering than needed (understeer); negative = counter/less (oversteer)
    const rawDiff =
      Math.abs(f.latG) < 0.25 && Math.abs(actualDeg) < 12
        ? 0
        : actualDeg * Math.sign(actualDeg || 1) - expectedDeg * Math.sign(actualDeg || 1);
    const indexDeg = Number(clamp(rawDiff, -35, 35).toFixed(1));
    const state: UndersteerPoint['state'] =
      indexDeg >= 6 ? 'understeer' : indexDeg <= -6 ? 'oversteer' : 'neutral';

    return { lapDistPct: f.lapDistPct, indexDeg, state };
  });
}

/**
 * Steering wheel angle histogram showing distribution and left/right symmetry.
 */
export function computeSteeringHistogram(
  frames: Array<Pick<TelemetryFrame, 'steeringRad'>>,
  bucketDeg = 15
): SteeringHistogramResult {
  const safeBucket = Math.max(5, Math.min(30, bucketDeg));
  const minBound = -90;
  const maxBound = 90;
  const bucketCount = Math.round((maxBound - minBound) / safeBucket);
  const counts = new Array<number>(bucketCount).fill(0);

  let leftCount = 0;
  let rightCount = 0;
  let peakAbsDeg = 0;

  for (const f of frames) {
    const deg = clamp(f.steeringRad * (180 / Math.PI) * 3, minBound, maxBound - 0.01);
    const idx = Math.floor((deg - minBound) / safeBucket);
    counts[clamp(idx, 0, bucketCount - 1)] += 1;
    if (deg < -3) leftCount += 1;
    else if (deg > 3) rightCount += 1;
    if (Math.abs(deg) > peakAbsDeg) peakAbsDeg = Math.abs(deg);
  }

  const total = Math.max(1, frames.length);
  const buckets: SteeringHistogramBucket[] = counts.map((c, idx) => {
    const bMin = minBound + idx * safeBucket;
    const bMax = bMin + safeBucket;
    return {
      minDeg: bMin,
      maxDeg: bMax,
      centerDeg: Math.round((bMin + bMax) / 2),
      pctOfLap: Number(((c / total) * 100).toFixed(1)),
    };
  });

  const leftPct = Math.round((leftCount / total) * 100);
  const rightPct = Math.round((rightCount / total) * 100);
  const asym = Math.abs(leftPct - rightPct);
  const asymmetryNote =
    frames.length < 10
      ? 'Drive a full lap to measure steering balance.'
      : asym >= 16
        ? `Clockwise/CCW bias: ${leftPct}% L / ${rightPct}% R — watch outer-side tire load.`
        : `Balanced steering load (${leftPct}% L / ${rightPct}% R).`;

  return {
    buckets,
    leftPct,
    rightPct,
    peakAbsDeg: Math.round(peakAbsDeg),
    asymmetryNote,
  };
}

/**
 * Fuel-corrected lap times remove the speed gained from burning fuel over a stint.
 */
export function computeFuelCorrectedLapTimes(
  laps: Array<{ lapNumber: number; lapTimeSec: number }>,
  fuelBurnPerLapL: number,
  carClass: CarClass
): FuelCorrectedLap[] {
  const secPerLiter = carClass === 'Hypercar' ? 0.025 : carClass === 'LMGT3' || carClass === 'GTE' ? 0.036 : 0.03;
  const safeBurn = Math.max(0, fuelBurnPerLapL || 0);

  return laps.map((lap, idx) => {
    // Compare each lap relative to lap 0's fuel load (subsequent laps are lighter -> add back time)
    const burnedSinceStart = idx * safeBurn;
    const adjustmentSec = Number((burnedSinceStart * secPerLiter).toFixed(3));
    return {
      lapNumber: lap.lapNumber,
      rawLapTimeSec: lap.lapTimeSec,
      fuelCorrectedLapTimeSec: Number((lap.lapTimeSec + adjustmentSec).toFixed(3)),
      fuelAdjustmentSec: adjustmentSec,
    };
  });
}

/**
 * Generates a lightweight JSON event payload suitable for SimHub / pedal haptics / bass shakers.
 */
export function buildSimHubEventPayload(
  frame: TelemetryFrame,
  pitStrategy: PitStrategyPlan,
  car: Pick<CarProfile, 'name' | 'carClass'>
) {
  return {
    schema: 'apex-engineer-haptics-v1',
    car: car.name,
    class: car.carClass,
    timestampMs: frame.timestampMs,
    speedKmh: Math.round(frame.speedKmh),
    gear: frame.gear,
    rpmPct: Number(((frame.rpm / Math.max(1000, frame.maxRpm)) * 100).toFixed(1)),
    absActive: frame.absActive,
    tcActive: frame.tcActive,
    frontLockIntensity: Number(clamp(frame.frontWheelSlip, 0, 1).toFixed(2)),
    rearSlipIntensity: Number(clamp(frame.rearWheelSlip, 0, 1).toFixed(2)),
    kerbOrOffTrack: frame.offTrackRisk >= 0.4,
    pitLimiterActive: Boolean(frame.pitLimiterActive),
    boxThisLap: pitStrategy.crashAlertActive || pitStrategy.recommendedPitLap === frame.lapNumber,
  };
}
