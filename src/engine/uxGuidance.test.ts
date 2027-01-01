import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGlanceableCue,
  compactCalloutCornerName,
  formatShortCornerLabel,
  getDeltaGlowState,
  getSpotterBarState,
  isHighWorkloadTraffic,
} from './uxGuidance';
import type { CarProfile, CornerDefinition, TelemetryFrame, TrackProfile } from '../types/telemetry';

const sampleCorner: CornerDefinition = {
  id: 't1',
  number: 1,
  name: 'Dunlop Bridge Chicane',
  sector: 1,
  startPct: 0.06,
  brakeMarkerPct: 0.075,
  apexPct: 0.095,
  exitPct: 0.125,
  targetGear: 3,
  targetEntrySpeedKmh: 245,
  targetApexSpeedKmh: 118,
  targetBrakePressure: 0.9,
  coachingCue: 'Brake at the 100m board and trail into the kerb.',
  mapPoint: { x: 20, y: 20 },
};

const sampleTrack: TrackProfile = {
  id: 'lemans',
  name: 'Circuit de la Sarthe',
  country: 'France',
  lengthKm: 13.626,
  referenceLapTimeSec: 205,
  svgPath: 'M 0 0 L 100 0',
  svgViewBox: '0 0 100 100',
  pathPoints: [
    { pct: 0, x: 0, y: 0 },
    { pct: 1, x: 100, y: 0 },
  ],
  corners: [sampleCorner],
};

const sampleCar: CarProfile = {
  id: '499p',
  name: 'Ferrari 499P',
  carClass: 'Hypercar',
  simSupported: ['lmu'],
  maxRpm: 8600,
  shiftRpm: 8000,
  topSpeedKmh: 338,
  optimalTireTempRange: [80, 95],
  defaultSetup: {} as CarProfile['defaultSetup'],
};

function makeFrame(overrides: Partial<TelemetryFrame> = {}): TelemetryFrame {
  return {
    timestampMs: 10000,
    lapNumber: 2,
    lapDistPct: 0.02,
    speedKmh: 280,
    rpm: 7800,
    maxRpm: 8600,
    gear: 6,
    throttle: 1,
    brake: 0,
    clutch: 0,
    steeringRad: 0,
    latG: 0.1,
    longG: 0.2,
    deltaSec: -0.25,
    fuelLiters: 42,
    tireTempC: { fl: 88, fr: 88, rl: 86, rr: 86 },
    tirePressurePsi: { fl: 26.8, fr: 26.8, rl: 26.4, rr: 26.4 },
    tireWearPct: { fl: 96, fr: 96, rl: 96, rr: 96 },
    brakeTempC: { fl: 580, fr: 580, rl: 420, rr: 420 },
    frontWheelSlip: 0.03,
    rearWheelSlip: 0.02,
    absActive: false,
    tcActive: false,
    offTrackRisk: 0.05,
    hazardAhead: false,
    hazardDistanceM: 999,
    hazardDescription: '',
    flagState: 'green',
    opponents: [],
    ...overrides,
  };
}

test('formatShortCornerLabel keeps radio labels compact without awkward truncation', () => {
  assert.equal(formatShortCornerLabel(sampleCorner), 'T1 · Dunlop Bridge');
  assert.equal(formatShortCornerLabel(null, 'Spotter'), 'Spotter');
});

test('compactCalloutCornerName shortens verbose Turn N (Name) headers', () => {
  assert.equal(compactCalloutCornerName('Turn 1 (Dunlop Bridge Chicane)'), 'T1 · Dunlop Bridge');
  assert.equal(compactCalloutCornerName('Spotter · Clear'), 'Spotter · Clear');
  assert.equal(compactCalloutCornerName(''), 'Track');
});

test('isHighWorkloadTraffic triggers only when fighting side-by-side or close defense', () => {
  assert.equal(isHighWorkloadTraffic(makeFrame(), sampleTrack, sampleCar, sampleCorner), false);
  const alongsideFrame = makeFrame({
    opponents: [
      {
        id: 'opp-1',
        carNumber: '7',
        driverName: 'Kobayashi',
        carName: 'Toyota GR010 Hybrid',
        carClass: 'Hypercar',
        safetyRating: 'clean',
        distanceMeters: 0.5,
        gapSeconds: 0.0,
        closingSpeedKmh: 2,
        speedKmh: 280,
        lateralSide: 'left',
        isAlongside: true,
        lapDistPct: 0.02,
        inPits: false,
      },
    ],
  });
  assert.equal(isHighWorkloadTraffic(alongsideFrame, sampleTrack, sampleCar, sampleCorner), true);
});

test('buildGlanceableCue produces crisp 2-4 word instructions across corner phases', () => {
  assert.equal(
    buildGlanceableCue(makeFrame(), sampleTrack, null, sampleCorner, { isLiveRunning: false }).text,
    'STANDBY · Ready'
  );
  assert.equal(
    buildGlanceableCue(makeFrame(), sampleTrack, null, sampleCorner, { inGarage: true }).text,
    'PIT LANE · Limiter 60'
  );
  assert.equal(
    buildGlanceableCue(makeFrame({ lapDistPct: 0.068 }), sampleTrack, null, sampleCorner, {
      isLiveRunning: true,
    }).text,
    '100m · G3 · Brake'
  );
  assert.equal(
    buildGlanceableCue(makeFrame({ lapDistPct: 0.095 }), sampleTrack, sampleCorner, sampleCorner, {
      isLiveRunning: true,
    }).text,
    'APEX · G3 · Roll'
  );
  assert.equal(
    buildGlanceableCue(makeFrame({ lapDistPct: 0.118 }), sampleTrack, sampleCorner, sampleCorner, {
      isLiveRunning: true,
    }).text,
    'EXIT · Full Gas'
  );
});

test('getDeltaGlowState maps faster/slower/neutral deltas cleanly', () => {
  assert.equal(getDeltaGlowState(0.01).kind, 'neutral');
  assert.equal(getDeltaGlowState(-0.75).kind, 'faster');
  assert.equal(getDeltaGlowState(-0.75).barPct, 25);
  assert.equal(getDeltaGlowState(1.5).kind, 'slower');
  assert.equal(getDeltaGlowState(1.5).barPct, 50);
});

test('getSpotterBarState flags left, right, three-wide, and closing traffic accurately', () => {
  assert.equal(getSpotterBarState(makeFrame()).headline, null);

  const oppBase = {
    carNumber: '51',
    driverName: 'Pier Guidi',
    carName: 'Ferrari 499P',
    carClass: 'Hypercar' as const,
    safetyRating: 'clean' as const,
    gapSeconds: 0,
    speedKmh: 280,
    lapDistPct: 0.02,
    inPits: false,
  };

  const leftOnly = getSpotterBarState(
    makeFrame({
      opponents: [{ ...oppBase, id: 'l', distanceMeters: 0, closingSpeedKmh: 0, lateralSide: 'left', isAlongside: true }],
    })
  );
  assert.equal(leftOnly.left, true);
  assert.equal(leftOnly.right, false);
  assert.equal(leftOnly.headline, 'CAR LEFT');

  const threeWide = getSpotterBarState(
    makeFrame({
      opponents: [
        { ...oppBase, id: 'l', distanceMeters: 0, closingSpeedKmh: 0, lateralSide: 'left', isAlongside: true },
        { ...oppBase, id: 'r', distanceMeters: 0, closingSpeedKmh: 0, lateralSide: 'right', isAlongside: true },
      ],
    })
  );
  assert.equal(threeWide.threeWide, true);
  assert.equal(threeWide.headline, 'THREE-WIDE · Hold Line');

  const closing = getSpotterBarState(
    makeFrame({
      opponents: [{ ...oppBase, id: 'c', distanceMeters: -25, closingSpeedKmh: 35, lateralSide: 'center', isAlongside: false }],
    })
  );
  assert.equal(closing.closingBehind, true);
  assert.equal(closing.headline, 'FASTER CAR CLOSING');
});

test('getSimConnectionDiagnostic separates standby preview, demo, live, and LMU plugin fix states', async () => {
  const { getSimConnectionDiagnostic } = await import('./uxGuidance');
  const baseStatus = {
    gameRunning: false,
    simId: null as null,
    gameName: null as null,
    connectionState: 'offline' as const,
    source: 'none' as const,
    telemetryQuality: 'none' as const,
    lastPacketAtMs: null as null,
    rawTrackName: null as null,
    rawCarName: null as null,
  };

  const standby = getSimConnectionDiagnostic(baseStatus, false, false);
  assert.equal(standby.mode, 'standby');
  assert.equal(standby.isSampleData, true);
  assert.equal(standby.badge, 'Preview Data');

  const demo = getSimConnectionDiagnostic(baseStatus, false, true);
  assert.equal(demo.mode, 'demo');
  assert.equal(demo.isSampleData, true);

  const lmuMissing = getSimConnectionDiagnostic(
    {
      ...baseStatus,
      gameRunning: true,
      simId: 'lmu',
      gameName: 'Le Mans Ultimate',
      connectionState: 'menus',
      source: 'none',
    },
    false,
    false
  );
  assert.equal(lmuMissing.mode, 'lmu_waiting_plugin');
  assert.ok(lmuMissing.fixSteps && lmuMissing.fixSteps.length >= 2);

  const live = getSimConnectionDiagnostic(
    {
      ...baseStatus,
      gameRunning: true,
      simId: 'lmu',
      gameName: 'Le Mans Ultimate',
      connectionState: 'on_track',
      source: 'shared-memory',
    },
    true,
    false
  );
  assert.equal(live.mode, 'live');
  assert.equal(live.isSampleData, false);
});
