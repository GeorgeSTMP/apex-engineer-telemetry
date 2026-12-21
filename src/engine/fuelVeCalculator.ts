import type { CarProfile, TrackProfile } from '../types/telemetry';
import { getClassFuelConfig, getLmuCarClassRules } from './lmuKnowledge';

export interface FuelVeCalcInput {
  car: CarProfile;
  track: TrackProfile;
  format: 'minutes' | 'laps';
  raceDurationMinutes: number;
  raceLaps: number;
  lapTimeSec?: number;
  observedFuelPerLapLiters?: number;
  observedVePerLapPct?: number;
  liftAndCoastPct?: number; // 0..15% fuel/VE saving
  safetyBufferLiters?: number;
}

export interface FuelVeCalcResult {
  estimatedLaps: number;
  effectiveFuelPerLapLiters: number;
  effectiveVePerLapPct: number | null;
  tankCapacityLiters: number;
  totalFuelRequiredLiters: number;
  totalVeRequiredPct: number | null;
  recommendedStartFuelLiters: number;
  recommendedStartVePct: number | null;
  maxLapsPerFuelTank: number;
  maxLapsPerVeTank: number | null;
  limitingFactor: 'virtual_energy' | 'fuel' | 'none';
  pitStopsRequired: number;
  refuelPerStopLiters: number;
  veTargetPerStopPct: number | null;
  summaryLine: string;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function calculateRaceFuelAndVe(input: FuelVeCalcInput): FuelVeCalcResult {
  const { car, track, format } = input;
  const classRules = getLmuCarClassRules(car.carClass);
  const fuelConfig = getClassFuelConfig(car.carClass);
  const isLongCircuit = track.lengthKm > 9;

  const defaultLapTimeSec =
    car.carClass === 'Hypercar'
      ? Math.round(track.referenceLapTimeSec)
      : car.carClass === 'LMP2'
        ? Math.round(track.referenceLapTimeSec * 1.04)
        : car.carClass === 'LMP3'
          ? Math.round(track.referenceLapTimeSec * 1.09)
          : car.carClass === 'GTE'
            ? Math.round(track.referenceLapTimeSec * 1.11)
            : Math.round(track.referenceLapTimeSec * 1.13);

  const lapTimeSec = Math.max(45, input.lapTimeSec ?? defaultLapTimeSec);
  const liftSaveFactor = 1 - clamp(input.liftAndCoastPct ?? 0, 0, 15) / 100;

  const baseFuelPerLap =
    typeof input.observedFuelPerLapLiters === 'number' && input.observedFuelPerLapLiters > 0.3
      ? input.observedFuelPerLapLiters
      : isLongCircuit
        ? fuelConfig.burnRefLongLiters
        : fuelConfig.burnRefShortLiters;

  const effectiveFuelPerLapLiters = Math.max(0.5, Math.round(baseFuelPerLap * liftSaveFactor * 100) / 100);

  const baseVePerLap = classRules.hasVirtualEnergy
    ? typeof input.observedVePerLapPct === 'number' && input.observedVePerLapPct > 0.5
      ? input.observedVePerLapPct
      : isLongCircuit
        ? (fuelConfig.veBurnRefLongPct ?? 11.2)
        : (fuelConfig.veBurnRefShortPct ?? 7.8)
    : null;

  const effectiveVePerLapPct =
    baseVePerLap !== null ? Math.max(0.5, Math.round(baseVePerLap * liftSaveFactor * 100) / 100) : null;

  const estimatedLaps =
    format === 'laps'
      ? Math.max(1, Math.round(input.raceLaps))
      : Math.max(1, Math.ceil((Math.max(5, input.raceDurationMinutes) * 60) / lapTimeSec) + 1);

  const safetyBufferLiters = Math.max(0.5, input.safetyBufferLiters ?? Math.max(1.2, effectiveFuelPerLapLiters * 0.4));
  const totalFuelRequiredLiters =
    Math.round((estimatedLaps * effectiveFuelPerLapLiters + safetyBufferLiters) * 10) / 10;
  const totalVeRequiredPct =
    effectiveVePerLapPct !== null
      ? Math.round((estimatedLaps * effectiveVePerLapPct + 2.5) * 10) / 10
      : null;

  const tankCapacityLiters = fuelConfig.tankCapacityLiters;
  const maxLapsPerFuelTank = Math.max(
    1,
    Math.floor((tankCapacityLiters - 1.0) / effectiveFuelPerLapLiters)
  );
  const maxLapsPerVeTank =
    effectiveVePerLapPct !== null
      ? Math.max(1, Math.floor(98 / effectiveVePerLapPct))
      : null;

  const maxStintLaps =
    maxLapsPerVeTank !== null ? Math.min(maxLapsPerFuelTank, maxLapsPerVeTank) : maxLapsPerFuelTank;

  const pitStopsRequired = Math.max(0, Math.ceil(estimatedLaps / Math.max(1, maxStintLaps)) - 1);

  const limitingFactor: FuelVeCalcResult['limitingFactor'] =
    pitStopsRequired === 0
      ? 'none'
      : maxLapsPerVeTank !== null && maxLapsPerVeTank <= maxLapsPerFuelTank
        ? 'virtual_energy'
        : 'fuel';

  const recommendedStartFuelLiters =
    pitStopsRequired === 0
      ? Math.min(tankCapacityLiters, Math.ceil(totalFuelRequiredLiters * 10) / 10)
      : tankCapacityLiters;
  const recommendedStartVePct = effectiveVePerLapPct !== null ? 100 : null;

  const remainingAfterStartFuel = Math.max(0, totalFuelRequiredLiters - recommendedStartFuelLiters);
  const refuelPerStopLiters =
    pitStopsRequired > 0
      ? Math.min(
          tankCapacityLiters,
          Math.ceil((remainingAfterStartFuel / pitStopsRequired) * 10) / 10
        )
      : 0;

  const veTargetPerStopPct =
    effectiveVePerLapPct !== null && pitStopsRequired > 0
      ? Math.min(
          100,
          Math.ceil(Math.max(10, ((totalVeRequiredPct ?? 100) - 100) / pitStopsRequired))
        )
      : null;

  const summaryLine =
    pitStopsRequired === 0
      ? `No-stop feasible (${estimatedLaps}L): load ${recommendedStartFuelLiters.toFixed(1)}L${
          effectiveVePerLapPct !== null ? ' & 100% VE' : ''
        } on grid.`
      : `${pitStopsRequired} pit stop${pitStopsRequired > 1 ? 's' : ''} (${
          limitingFactor === 'virtual_energy' ? 'VE-limited' : 'Fuel-limited'
        } ~${maxStintLaps}L/stint): start ${recommendedStartFuelLiters.toFixed(0)}L, add ${refuelPerStopLiters.toFixed(1)}L${
          veTargetPerStopPct !== null ? ` + ${veTargetPerStopPct}% VE` : ''
        }/stop.`;

  return {
    estimatedLaps,
    effectiveFuelPerLapLiters,
    effectiveVePerLapPct,
    tankCapacityLiters,
    totalFuelRequiredLiters,
    totalVeRequiredPct,
    recommendedStartFuelLiters,
    recommendedStartVePct,
    maxLapsPerFuelTank,
    maxLapsPerVeTank,
    limitingFactor,
    pitStopsRequired,
    refuelPerStopLiters,
    veTargetPerStopPct,
    summaryLine,
  };
}
