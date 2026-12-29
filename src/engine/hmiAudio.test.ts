import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBrakingOrApexZone,
  inferRadioChannel,
  inferSpatialPan,
  getRadioChannelPriority,
  getEarconProfile,
  computeShiftLights,
  computeMiniSectorSegments,
  computeBrakingPhaseScore,
  buildStintDegradationSeries,
  buildLapTelemetryCsv,
} from './hmiAudio.ts';
import type { CornerComparison, TelemetryFrame } from '../types/telemetry.ts';

function makeFrame(overrides: Partial<TelemetryFrame> = {}): TelemetryFrame {
  return {
    timestampMs: 0,
    lapNumber: 3,
    lapDistPct: 0.1,
    speedKmh: 210,
    rpm: 6800,
    maxRpm: 8500,
    gear: 4,
    throttle: 1,
    brake: 0,
    steeringRad: 0.03,
    deltaSec: -0.05,
    fuelLiters: 42.5,
    tireTempC: { fl: 86, fr: 88, rl: 84, rr: 85 },
    tirePressurePsi: { fl: 26.8, fr: 26.9, rl: 26.5, rr: 26.6 },
    tireWearPct: { fl: 92, fr: 90, rl: 94, rr: 93 },
    brakeTempC: { fl: 480, fr: 485, rl: 410, rr: 415 },
    latG: 0.2,
    longG: 0.4,
    tcActive: false,
    absActive: false,
    frontWheelSlip: 0.02,
    rearWheelSlip: 0.03,
    offTrack: false,
    surface: 'dry',
    trackTempC: 31,
    airTempC: 24,
    hazardAhead: false,
    hazardDistanceM: 999,
    carAheadGapSec: 5,
    carBehindGapSec: 5,
    opponentsNearby: [],
    ...overrides,
  } as TelemetryFrame;
}

test('isBrakingOrApexZone suppresses non-urgent calls during braking, apex, or high steering at speed', () => {
  const track = {
    corners: [{ brakeMarkerPct: 0.22, apexPct: 0.26, exitPct: 0.3 }],
  } as any;

  assert.equal(
    isBrakingOrApexZone({ brake: 0.25, lapDistPct: 0.05, steeringRad: 0, speedKmh: 180 }, track),
    true
  );
  assert.equal(
    isBrakingOrApexZone({ brake: 0, lapDistPct: 0.24, steeringRad: 0.08, speedKmh: 140 }, track),
    true
  );
  assert.equal(
    isBrakingOrApexZone({ brake: 0, lapDistPct: 0.55, steeringRad: 0.32, speedKmh: 130 }, track),
    true
  );
  assert.equal(
    isBrakingOrApexZone({ brake: 0.05, lapDistPct: 0.55, steeringRad: 0.04, speedKmh: 245 }, track),
    false
  );
});

test('inferSpatialPan and inferRadioChannel separate spotter left/right from engineer and coach', () => {
  assert.equal(inferRadioChannel({ category: 'racecraft', message: 'Car left!' }), 'spotter');
  assert.ok(inferSpatialPan({ category: 'racecraft', message: 'Car left!' }) < -0.5);
  assert.ok(inferSpatialPan({ category: 'racecraft', message: 'Car right — hold line.' }) > 0.5);
  assert.equal(inferSpatialPan({ category: 'braking', message: 'Brake earlier.' }), 0);
  assert.equal(inferRadioChannel({ category: 'strategy', message: 'Pit window open.' }), 'engineer');
  assert.equal(inferRadioChannel({ category: 'braking', message: 'Release brake smoother.' }), 'coach');
});

test('getRadioChannelPriority ranks safety/spotter above routine coaching and info', () => {
  assert.equal(getRadioChannelPriority('hazard', 'urgent'), 4);
  assert.equal(getRadioChannelPriority('racecraft', 'warning'), 4);
  assert.ok(getRadioChannelPriority('track_limits', 'warning') > getRadioChannelPriority('tires_optimal', 'info'));
});

test('getEarconProfile keeps tones above low engine drone band', () => {
  for (const kind of ['hazard', 'spotter', 'pit_confirm', 'warning', 'coaching', 'info'] as const) {
    const profile = getEarconProfile(kind);
    assert.ok(profile.steps.length >= 1);
    for (const step of profile.steps) {
      assert.ok(step.freqHz >= 650, `${kind} frequency should exceed engine drone`);
    }
  }
});

test('computeShiftLights transitions green -> amber -> red -> blue and flashes near redline or pit limiter', () => {
  const low = computeShiftLights(4000, 8500, false, 12);
  assert.equal(low.activeCount, 0);
  assert.equal(low.isShiftFlash, false);

  const high = computeShiftLights(8250, 8500, false, 12);
  assert.equal(high.activeCount, 12);
  assert.equal(high.isShiftFlash, true);
  assert.equal(high.leds[0].zone, 'green');
  assert.equal(high.leds[11].zone, 'blue');

  const limiter = computeShiftLights(3200, 8500, true, 12);
  assert.equal(limiter.isPitLimiter, true);
  assert.ok(limiter.leds.some((l) => l.lit && l.zone === 'amber'));
});

test('computeMiniSectorSegments classifies faster, slower, and big_loss deltas', () => {
  const frames = [
    { lapDistPct: 0.0, deltaSec: 0 },
    { lapDistPct: 0.15, deltaSec: -0.08 },
    { lapDistPct: 0.35, deltaSec: 0.04 },
    { lapDistPct: 0.6, deltaSec: 0.18 },
    { lapDistPct: 0.99, deltaSec: 0.18 },
  ];
  const segs = computeMiniSectorSegments(frames, 12);
  assert.equal(segs.length, 12);
  assert.ok(segs.some((s) => s.status === 'faster'));
  assert.ok(segs.some((s) => s.status === 'big_loss'));
});

test('computeBrakingPhaseScore produces 0-100 scores and actionable headline', () => {
  const corner: CornerComparison = {
    cornerId: 't1',
    cornerNumber: 1,
    cornerName: 'La Source',
    sector: 1,
    brakingDeltaMeters: 18,
    entrySpeedDeltaKmh: 6,
    minApexSpeedDeltaKmh: -4,
    exitSpeedDeltaKmh: -3,
    trailBrakingScore: 76,
    timeLostSec: 0.32,
    primaryIssue: 'Braked late.',
  };
  const score = computeBrakingPhaseScore(corner);
  assert.ok(score.initialHitPct >= 25 && score.initialHitPct <= 100);
  assert.ok(score.trailDecayPct >= 25 && score.trailDecayPct <= 100);
  assert.ok(score.releaseSmoothPct >= 25 && score.releaseSmoothPct <= 100);
  assert.ok(score.initialHitPct < score.releaseSmoothPct);
  assert.ok(score.headline.length > 10);
});

test('computeBrakingPhaseScore avoids Reference-grade headline when one phase dips below 85%', () => {
  // Exact 0m brake delta, 0 exit loss, 0 time loss -> high initial/release (~99), lower trail score (~78)
  const corner: CornerComparison = {
    cornerId: 't2',
    cornerNumber: 2,
    cornerName: 'Les Combes',
    sector: 1,
    brakingDeltaMeters: 0,
    entrySpeedDeltaKmh: 0,
    minApexSpeedDeltaKmh: 0,
    exitSpeedDeltaKmh: 0,
    trailBrakingScore: 69,
    timeLostSec: 0,
    primaryIssue: 'Trail decay slightly abrupt.',
  };
  const score = computeBrakingPhaseScore(corner);
  assert.ok(score.overallPct >= 88, `Expected overall >= 88, got ${score.overallPct}`);
  assert.ok(score.trailDecayPct < 85, `Expected trail < 85, got ${score.trailDecayPct}`);
  assert.doesNotMatch(score.headline, /Reference-grade/i);
  assert.match(score.headline, /Bleed brake pressure/i);
});

test('buildStintDegradationSeries detects pace cliff and computes wear rate', () => {
  const laps = [
    { lapNumber: 1, lapTimeSec: 138.2, avgTireWearPct: 96 },
    { lapNumber: 2, lapTimeSec: 138.4, avgTireWearPct: 86 },
    { lapNumber: 3, lapTimeSec: 139.6, avgTireWearPct: 74 },
    { lapNumber: 4, lapTimeSec: 140.4, avgTireWearPct: 62 },
  ];
  const series = buildStintDegradationSeries(laps);
  assert.ok(series !== null);
  assert.equal(series!.hasMeasuredWear, true);
  assert.equal(series!.cliffLapNumber, 3);
  assert.ok(series!.wearDropPerLapPct !== null && series!.wearDropPerLapPct > 10);
  assert.ok(series!.paceDropPerLapSec > 0.5);

  const noWear = buildStintDegradationSeries([
    { lapNumber: 1, lapTimeSec: 138.2 },
    { lapNumber: 2, lapTimeSec: 139.1 },
  ]);
  assert.ok(noWear !== null);
  assert.equal(noWear!.hasMeasuredWear, false);
  assert.equal(noWear!.wearDropPerLapPct, null);
  assert.equal(noWear!.points[0].avgTireWearPct, null);
});

test('buildLapTelemetryCsv outputs RFC-4180 CSV with escaped lap label', () => {
  const csv = buildLapTelemetryCsv([makeFrame()], 'Lap 3, "Spa"');
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('lap_label,lap_number,lap_dist_pct'));
  assert.ok(lines[1].startsWith('"Lap 3, ""Spa""",3,0.1000'));
});
