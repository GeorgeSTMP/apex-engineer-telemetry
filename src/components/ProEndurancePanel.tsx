import { useMemo } from 'react';
import { CloudRain, Fuel, ShieldCheck, AlertTriangle } from 'lucide-react';
import type {
  OpponentCar,
  PitStrategyPlan,
  TelemetryFrame,
  TrackProfile,
} from '../types/telemetry';
import {
  computeDamageRepairEstimate,
  computeImoTireDiagnostics,
  computeLiftAndCoastPlan,
  computePitRejoinPrediction,
  computeWetCrossoverStatus,
} from '../engine/proTelemetry';

interface ProEndurancePanelProps {
  frame: TelemetryFrame;
  track: TrackProfile;
  opponents: OpponentCar[];
  pitStrategy: PitStrategyPlan;
  wetnessSamples: Array<Pick<TelemetryFrame, 'trackWetnessPct' | 'rainIntensityPct'>>;
}

function zoneTempColor(tempC: number | null): string {
  if (tempC === null) return 'bg-slate-800';
  if (tempC < 65) return 'bg-sky-500/80';
  if (tempC < 96) return 'bg-emerald-500/85';
  if (tempC < 105) return 'bg-amber-400/90';
  return 'bg-rose-500/90';
}

export function ProEndurancePanel({
  frame,
  track,
  opponents,
  pitStrategy,
  wetnessSamples,
}: ProEndurancePanelProps) {
  const imoWheels = useMemo(() => computeImoTireDiagnostics(frame), [frame]);
  const hasAnyIco = imoWheels.some((w) => w.diagnosis !== 'unavailable');

  const wetStatus = useMemo(
    () =>
      computeWetCrossoverStatus(
        wetnessSamples.length > 0 ? wetnessSamples : [frame],
        pitStrategy.currentCompound
      ),
    [wetnessSamples, frame, pitStrategy.currentCompound]
  );

  const liftPlan = useMemo(
    () => computeLiftAndCoastPlan(pitStrategy, track),
    [pitStrategy, track]
  );

  const rejoinPred = useMemo(
    () =>
      computePitRejoinPrediction(
        frame,
        opponents,
        track,
        pitStrategy.pitLaneLossTotalSec || 32
      ),
    [frame, opponents, track, pitStrategy.pitLaneLossTotalSec]
  );

  const damageEst = useMemo(() => computeDamageRepairEstimate(frame), [frame]);

  return (
    <div className="space-y-5" data-testid="pro-endurance-panel">
      {/* 1. IMO Tire Contact Patch & Camber/PSI */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <h3 className="text-xs font-semibold text-slate-200">
            Tire Temp Profile (Inner · Center · Outer)
          </h3>
          <span className="text-[11px] text-slate-400">
            {hasAnyIco ? 'Live shared-memory I/C/O' : 'I/C/O sensors unavailable in standby / REST'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {imoWheels.map((wheel) => {
            const avgFallback = frame.tireTempC[wheel.corner];
            return (
              <div
                key={wheel.corner}
                className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-slate-100">{wheel.label}</span>
                  <span
                    className={`font-mono text-[11px] font-medium ${
                      wheel.diagnosis === 'optimal'
                        ? 'text-emerald-400'
                        : wheel.diagnosis === 'unavailable'
                          ? 'text-slate-400'
                          : 'text-amber-300'
                    }`}
                  >
                    {wheel.diagnosis === 'unavailable'
                      ? `Avg ${Math.round(avgFallback)}°C`
                      : wheel.diagnosis === 'optimal'
                        ? 'Balanced'
                        : wheel.diagnosis === 'hot_inside'
                          ? `In +${wheel.spreadIO}°`
                          : wheel.diagnosis === 'hot_outside'
                            ? `Out +${Math.abs(wheel.spreadIO ?? 0)}°`
                            : wheel.diagnosis === 'overinflated'
                              ? `Crown +${wheel.crownDelta}°`
                              : `Edges +${Math.abs(wheel.crownDelta ?? 0)}°`}
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {([
                    { label: 'IN', val: wheel.innerC },
                    { label: 'MID', val: wheel.centerC },
                    { label: 'OUT', val: wheel.outerC },
                  ] as const).map((zone) => (
                    <div key={zone.label} className="space-y-1">
                      <div className={`h-2 w-full rounded-sm ${zoneTempColor(zone.val)}`} />
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-400">
                        <span>{zone.label}</span>
                        <span className="text-slate-200">
                          {zone.val !== null ? `${Math.round(zone.val)}°` : '—'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <p className="mt-2 text-[11px] leading-snug text-slate-400">
                  {wheel.recommendation}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Wet Crossover + Lift & Coast + Pit Rejoin (Compact 3-column strip) */}
      <div className="grid grid-cols-1 gap-5 border-t border-white/[0.07] pt-4 md:grid-cols-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <CloudRain className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            <span>Weather &amp; Crossover</span>
          </div>
          <div
            className={`text-xs font-semibold ${
              wetStatus.call === 'stay' ? 'text-slate-100' : 'text-amber-300'
            }`}
          >
            {wetStatus.headline}
          </div>
          <div className="text-[11px] text-slate-400">
            {wetStatus.wetnessPct}% wet · {wetStatus.trend} · {wetStatus.wetLineTip}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <Fuel className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>VE / Fuel Lift-and-Coast</span>
          </div>
          <div
            className={`text-xs font-semibold ${
              liftPlan.deficitLaps > 0 ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {liftPlan.headline}
          </div>
          <div className="text-[11px] text-slate-400">
            Limiting factor:{' '}
            {liftPlan.limitingFactor === 'virtual_energy'
              ? 'Virtual Energy'
              : liftPlan.limitingFactor === 'fuel'
                ? 'Fuel'
                : 'Tires'}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            {damageEst.hasDamage ? (
              <AlertTriangle className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            )}
            <span>Car Health &amp; Pit Rejoin</span>
          </div>
          <div
            className={`text-xs font-semibold ${
              damageEst.hasDamage ? 'text-rose-400' : 'text-slate-100'
            }`}
          >
            {damageEst.headline}
          </div>
          <div className="text-[11px] text-slate-400">{rejoinPred.summary}</div>
        </div>
      </div>

      {/* 3. Damage Zones Row */}
      <div className="grid grid-cols-2 gap-2 border-t border-white/[0.07] pt-3.5 sm:grid-cols-5">
        {damageEst.zones.map((z) => (
          <div key={z.id} className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">{z.label}</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  z.severity === 'critical'
                    ? 'text-rose-400'
                    : z.severity === 'minor'
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                }`}
              >
                {z.integrityPct}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
              <div
                className={`h-full rounded-full ${
                  z.severity === 'critical'
                    ? 'bg-rose-400'
                    : z.severity === 'minor'
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, z.integrityPct))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
