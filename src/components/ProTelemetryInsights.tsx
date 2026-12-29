import { useMemo } from 'react';
import type { CarClass, LapRecord, TelemetryFrame } from '../types/telemetry';
import {
  computeFuelCorrectedLapTimes,
  computeSteeringHistogram,
  computeUndersteerOversteerSeries,
} from '../engine/proTelemetry';
import { formatLapTime } from '../engine/coachRules';

interface ProTelemetryInsightsProps {
  frames: TelemetryFrame[];
  recordedLaps: LapRecord[];
  fuelBurnPerLapL: number;
  carClass: CarClass;
}

export function ProTelemetryInsights({
  frames,
  recordedLaps,
  fuelBurnPerLapL,
  carClass,
}: ProTelemetryInsightsProps) {
  const balanceSeries = useMemo(
    () => computeUndersteerOversteerSeries(frames, carClass === 'Hypercar' ? 3.1 : 2.75),
    [frames, carClass]
  );

  const histogram = useMemo(() => computeSteeringHistogram(frames, 15), [frames]);

  const fuelCorrected = useMemo(
    () => computeFuelCorrectedLapTimes(recordedLaps, fuelBurnPerLapL, carClass),
    [recordedLaps, fuelBurnPerLapL, carClass]
  );

  const usPath = useMemo(() => {
    if (balanceSeries.length < 2) return '';
    const w = 600;
    const h = 110;
    const midY = h / 2;
    return balanceSeries
      .map((pt, i) => {
        const x = (i / Math.max(1, balanceSeries.length - 1)) * w;
        const y = midY - (pt.indexDeg / 35) * (h * 0.44);
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [balanceSeries]);

  const understeerPct = useMemo(() => {
    if (balanceSeries.length === 0) return 0;
    return Math.round(
      (balanceSeries.filter((p) => p.state === 'understeer').length / balanceSeries.length) * 100
    );
  }, [balanceSeries]);

  const oversteerPct = useMemo(() => {
    if (balanceSeries.length === 0) return 0;
    return Math.round(
      (balanceSeries.filter((p) => p.state === 'oversteer').length / balanceSeries.length) * 100
    );
  }, [balanceSeries]);

  const maxBucketPct = Math.max(1, ...histogram.buckets.map((b) => b.pctOfLap));

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12" data-testid="pro-telemetry-insights">
      {/* Understeer / Oversteer Math Channel */}
      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Understeer / Oversteer Index
            </h3>
            <p className="text-[11px] text-slate-400">
              Expected lateral-G steer angle vs actual wheel input (+ understeer / − oversteer)
            </p>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className="text-amber-300">US {understeerPct}%</span>
            <span className="text-rose-400">OS {oversteerPct}%</span>
          </div>
        </div>

        {balanceSeries.length >= 2 ? (
          <div className="mt-3 space-y-1">
            <div className="flex items-center justify-between font-mono text-[10px] text-amber-300">
              <span>+35° Understeer</span>
              <span className="text-slate-500">0° Neutral</span>
            </div>
            <svg
              viewBox="0 0 600 110"
              className="h-24 w-full rounded bg-[#0A0E16]/70"
              role="img"
              aria-label="Understeer and oversteer math channel trace"
            >
              <line x1="0" y1="55" x2="600" y2="55" stroke="rgba(148,163,184,0.28)" strokeDasharray="4 4" />
              <path d={usPath} fill="none" stroke="#22d3ee" strokeWidth="1.8" />
            </svg>
            <div className="font-mono text-[10px] text-rose-400">−35° Oversteer</div>
          </div>
        ) : (
          <p className="mt-4 text-xs text-slate-400">No telemetry samples loaded yet.</p>
        )}
      </div>

      {/* Steering Angle Histogram */}
      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 lg:col-span-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">Steering Histogram</h3>
          <span className="font-mono text-[11px] tabular-nums text-cyan-300">
            Peak {histogram.peakAbsDeg}°
          </span>
        </div>

        <div className="mt-3 flex h-24 items-end gap-1">
          {histogram.buckets.map((b) => (
            <div key={b.centerDeg} className="flex flex-1 flex-col items-center gap-1">
              <div
                className="w-full rounded-t bg-cyan-400/75"
                style={{ height: `${Math.max(2, (b.pctOfLap / maxBucketPct) * 76)}px` }}
                title={`${b.minDeg}° to ${b.maxDeg}°: ${b.pctOfLap}%`}
              />
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-400">
          <span>−90° L</span>
          <span>0°</span>
          <span>+90° R</span>
        </div>
        <p className="mt-2 text-[11px] text-slate-400">{histogram.asymmetryNote}</p>
      </div>

      {/* Fuel-Corrected Lap Pace (shown when >= 2 recorded laps exist) */}
      {fuelCorrected.length >= 2 && (
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
            <h3 className="text-sm font-semibold text-slate-100">Fuel-Corrected Pace</h3>
            <span className="text-[11px] text-slate-400">
              Normalized to Lap {fuelCorrected[0].lapNumber} fuel weight
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
            {fuelCorrected.slice(-6).map((lap) => (
              <div key={lap.lapNumber} className="font-mono text-xs tabular-nums">
                <div className="text-[11px] text-slate-400">Lap {lap.lapNumber}</div>
                <div className="font-semibold text-slate-100">
                  {formatLapTime(lap.fuelCorrectedLapTimeSec)}
                </div>
                <div className="text-[11px] text-slate-400">
                  Raw {formatLapTime(lap.rawLapTimeSec)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
