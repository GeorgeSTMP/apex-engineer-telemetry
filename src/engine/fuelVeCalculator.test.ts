import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, TRACKS } from '../data/circuitsAndCars';
import { calculateRaceFuelAndVe } from './fuelVeCalculator';

test('calculateRaceFuelAndVe computes Hypercar Virtual Energy limited stint accurately for timed race', () => {
  const hypercar = CARS.find((c) => c.carClass === 'Hypercar')!;
  const lemans = TRACKS.find((t) => t.id === 'lemans') ?? TRACKS[0];

  const res = calculateRaceFuelAndVe({
    car: hypercar,
    track: lemans,
    format: 'minutes',
    raceDurationMinutes: 60,
    raceLaps: 18,
  });

  assert.equal(res.tankCapacityLiters, 90);
  assert.ok(res.effectiveVePerLapPct !== null && res.effectiveVePerLapPct > 5);
  assert.equal(res.limitingFactor, 'virtual_energy');
  assert.ok(res.pitStopsRequired >= 1);
  assert.equal(res.recommendedStartVePct, 100);
  assert.ok(res.veTargetPerStopPct !== null && res.veTargetPerStopPct > 0);
  assert.match(res.summaryLine, /VE-limited|VE/);
});

test('calculateRaceFuelAndVe uses LMGT3 105L fuel tank without Virtual Energy and honors Lift & Coast', () => {
  const gt3 = CARS.find((c) => c.carClass === 'LMGT3')!;
  const spa = TRACKS.find((t) => t.id === 'spa') ?? TRACKS[1];

  const fullPush = calculateRaceFuelAndVe({
    car: gt3,
    track: spa,
    format: 'laps',
    raceDurationMinutes: 45,
    raceLaps: 24,
    liftAndCoastPct: 0,
  });

  const liftCoast = calculateRaceFuelAndVe({
    car: gt3,
    track: spa,
    format: 'laps',
    raceDurationMinutes: 45,
    raceLaps: 24,
    liftAndCoastPct: 10,
  });

  assert.equal(fullPush.tankCapacityLiters, 105);
  assert.equal(fullPush.effectiveVePerLapPct, null);
  assert.equal(fullPush.recommendedStartVePct, null);
  assert.equal(fullPush.veTargetPerStopPct, null);
  assert.equal(fullPush.estimatedLaps, 24);
  assert.ok(liftCoast.effectiveFuelPerLapLiters < fullPush.effectiveFuelPerLapLiters);
  assert.ok(liftCoast.totalFuelRequiredLiters < fullPush.totalFuelRequiredLiters);
});

test('calculateRaceFuelAndVe supports LMP2, LMP3, and GTE fuel tanks and no-stop races', () => {
  const lmp2 = CARS.find((c) => c.carClass === 'LMP2')!;
  const lmp3 = CARS.find((c) => c.carClass === 'LMP3')!;
  const gte = CARS.find((c) => c.carClass === 'GTE')!;
  const monza = TRACKS.find((t) => t.id === 'monza') ?? TRACKS[1];

  const sprintLmp3 = calculateRaceFuelAndVe({
    car: lmp3,
    track: monza,
    format: 'laps',
    raceDurationMinutes: 20,
    raceLaps: 10,
  });
  assert.equal(sprintLmp3.tankCapacityLiters, 100);
  assert.equal(sprintLmp3.pitStopsRequired, 0);
  assert.equal(sprintLmp3.limitingFactor, 'none');
  assert.match(sprintLmp3.summaryLine, /No-stop feasible/);

  const lmp2Res = calculateRaceFuelAndVe({
    car: lmp2,
    track: monza,
    format: 'laps',
    raceDurationMinutes: 45,
    raceLaps: 20,
  });
  assert.equal(lmp2Res.tankCapacityLiters, 75);

  const gteRes = calculateRaceFuelAndVe({
    car: gte,
    track: monza,
    format: 'laps',
    raceDurationMinutes: 45,
    raceLaps: 20,
  });
  assert.equal(gteRes.tankCapacityLiters, 95);
});
