import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeImoTireDiagnostics,
  computeWetCrossoverStatus,
  computeLiftAndCoastPlan,
  computePitRejoinPrediction,
  computeDamageRepairEstimate,
  computeUndersteerOversteerSeries,
  computeSteeringHistogram,
  computeFuelCorrectedLapTimes,
  buildSimHubEventPayload,
} from './proTelemetry.ts';
import { formatBrakeDeltaMeters, formatBrakeDeltaNote } from '../utils/formatters.ts';
import type { OpponentCar, TelemetryFrame } from '../types/telemetry.ts';

function makeFrame(overrides: Partial<TelemetryFrame> = {}): TelemetryFrame {
  return {
    timestampMs: 1000,
    lapNumber: 3,
    lapDistPct: 0.42,
    speedKmh: 215,
    rpm: 7100,
    maxRpm: 8500,
    gear: 4,
    throttle: 0.9,
    brake: 0,
    steeringRad: 0.08,
    latG: 1.1,
    longG: 0.2,
    deltaSec: -0.1,
    fuelLiters: 42,
    tireTempC: { fl: 92, fr: 88, rl: 86, rr: 85 },
    tirePressurePsi: { fl: 26.8, fr: 26.7, rl: 26.4, rr: 26.5 },
    tireWearPct: { fl: 88, fr: 90, rl: 92, rr: 91 },
    brakeTempC: { fl: 490, fr: 480, rl: 420, rr: 415 },
    frontWheelSlip: 0.04,
    rearWheelSlip: 0.05,
    absActive: false,
    tcActive: false,
    offTrackRisk: 0,
    hazardAhead: false,
    hazardDistanceM: 999,
    hazardDescription: '',
    flagState: 'green',
    ...overrides,
  };
}

test('formatBrakeDeltaMeters renders 0m without misleading plus sign', () => {
  assert.equal(formatBrakeDeltaMeters(0), '0m');
  assert.equal(formatBrakeDeltaMeters(-0.2), '0m');
  assert.equal(formatBrakeDeltaMeters(8), '+8m');
  assert.equal(formatBrakeDeltaMeters(-11), '-11m');
  assert.equal(formatBrakeDeltaNote(0), 'On ref mark');
  assert.equal(formatBrakeDeltaNote(5), 'Later than ref');
  assert.equal(formatBrakeDeltaNote(-5), 'Earlier than ref');
});

test('computeImoTireDiagnostics detects hot inside, overinflated crown, and unavailable state honestly', () => {
  const missing = computeImoTireDiagnostics(makeFrame());
  assert.ok(missing.every((w) => w.diagnosis === 'unavailable' && w.innerC === null));

  const diag = computeImoTireDiagnostics(
    makeFrame({
      tireTempICO: {
        fl: [101, 90, 86], // spreadIO +15 -> hot_inside
        fr: [84, 94, 83], // crownDelta +10.5 -> overinflated
        rl: [88, 86, 85], // optimal
        rr: [82, 83, 89], // spreadIO -7 -> hot_outside
      },
    })
  );
  assert.equal(diag[0].diagnosis, 'hot_inside');
  assert.equal(diag[1].diagnosis, 'overinflated');
  assert.equal(diag[2].diagnosis, 'optimal');
  assert.equal(diag[3].diagnosis, 'hot_outside');
});

test('computeWetCrossoverStatus recommends box_wets and box_slicks accurately', () => {
  const wetting = computeWetCrossoverStatus(
    [
      { trackWetnessPct: 16, rainIntensityPct: 20 },
      { trackWetnessPct: 24, rainIntensityPct: 30 },
    ],
    'Medium'
  );
  assert.equal(wetting.trend, 'wetting');
  assert.equal(wetting.call, 'box_wets');

  const drying = computeWetCrossoverStatus(
    [
      { trackWetnessPct: 28, rainIntensityPct: 5 },
      { trackWetnessPct: 14, rainIntensityPct: 0 },
    ],
    'Wet'
  );
  assert.equal(drying.trend, 'drying');
  assert.equal(drying.call, 'box_slicks');
});

test('computeLiftAndCoastPlan calculates VE lift meters when VE limits stint', () => {
  const plan = computeLiftAndCoastPlan(
    {
      raceLengthLaps: 10,
      currentLap: 5,
      lapsOfFuelLeft: 7.2,
      lapsOfVeLeft: 5.4,
      stintLimitingFactor: 'virtual_energy',
      pitNeededThisRace: true,
    },
    {
      corners: [
        { targetBrakePressure: 0.9 },
        { targetBrakePressure: 0.85 },
        { targetBrakePressure: 0.4 },
      ] as any,
    }
  );
  assert.equal(plan.limitingFactor, 'virtual_energy');
  assert.ok(plan.deficitLaps > 0);
  assert.ok(plan.liftMetersPerZone >= 25);
});

test('computePitRejoinPrediction detects clean air vs traffic at rejoin point', () => {
  const track = {
    lengthKm: 6.0,
    referenceLapTimeSec: 120,
    corners: [{ number: 1, name: 'T1', apexPct: 0.15 }],
  } as any;
  const opp: OpponentCar = {
    id: '1',
    carNumber: '7',
    driverName: 'A',
    carClass: 'Hypercar',
    carName: 'Toyota',
    lapDistPct: 0.17,
    speedKmh: 200,
    gapSeconds: 1,
    distanceMeters: 100,
    closingSpeedKmh: 0,
    lateralSide: 'center',
    isAlongside: false,
    safetyRating: 'clean',
  };
  const pred = computePitRejoinPrediction(
    { lapDistPct: 0.42, speedKmh: 200 },
    [opp],
    track,
    30
  );
  assert.ok(Math.abs(pred.rejoinPct - 0.17) < 0.01);
  assert.equal(pred.inCleanAir, false);
});

test('computeDamageRepairEstimate flags flat tire and damaged wing', () => {
  const est = computeDamageRepairEstimate(
    makeFrame({
      flatTire: true,
      damageZones: { frontWingPct: 62, rearWingPct: 100, suspensionPct: 90, bodyPct: 100 },
    })
  );
  assert.equal(est.hasDamage, true);
  assert.ok(est.totalRepairSec >= 30);
});

test('computeUndersteerOversteerSeries and computeSteeringHistogram return valid metrics', () => {
  const frames = [
    { lapDistPct: 0.1, speedKmh: 160, latG: 1.5, steeringRad: 0.25 },
    { lapDistPct: 0.2, speedKmh: 180, latG: 0.1, steeringRad: 0.0 },
    { lapDistPct: 0.3, speedKmh: 150, latG: -1.4, steeringRad: -0.05 },
  ];
  const us = computeUndersteerOversteerSeries(frames);
  assert.equal(us.length, 3);
  const hist = computeSteeringHistogram(frames, 15);
  assert.ok(hist.buckets.length > 0);
  assert.ok(hist.peakAbsDeg > 0);
});

test('computeFuelCorrectedLapTimes adjusts lighter late-stint laps upwards', () => {
  const corrected = computeFuelCorrectedLapTimes(
    [
      { lapNumber: 1, lapTimeSec: 120.0 },
      { lapNumber: 5, lapTimeSec: 119.9 },
    ],
    2.5,
    'LMGT3'
  );
  assert.equal(corrected[0].fuelAdjustmentSec, 0);
  assert.ok(corrected[1].fuelCorrectedLapTimeSec > corrected[1].rawLapTimeSec);
});

test('buildSimHubEventPayload produces valid haptics schema', () => {
  const payload = buildSimHubEventPayload(
    makeFrame({ absActive: true, frontWheelSlip: 0.55 }),
    { crashAlertActive: false, recommendedPitLap: 3 } as any,
    { name: 'Porsche 963', carClass: 'Hypercar' }
  );
  assert.equal(payload.schema, 'apex-engineer-haptics-v1');
  assert.equal(payload.absActive, true);
  assert.equal(payload.boxThisLap, true);
});
