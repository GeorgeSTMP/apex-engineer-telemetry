import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { CarClass, DriverProfile, TrackProfile } from '../types/telemetry';
import { CARS, getTrackById } from '../data/circuitsAndCars';
import { parseImportedDriverProfileJson } from '../engine/releaseUx';
import { computeThenVsNowSummary } from '../engine/coachingExperience';
import { Download, RotateCcw, Upload } from 'lucide-react';

interface DriverProgressViewProps {
  driverProfile: DriverProfile;
  track: TrackProfile;
  onResetProfile: () => void;
  onImportProfile?: (profile: DriverProfile) => void;
  onInspectTelemetryCorner?: (trackId: string, cornerId: string) => void;
  onStartDemo?: () => void;
  onOpenSimBridge?: () => void;
}

const ALL_CLASSES: CarClass[] = ['Hypercar', 'LMP2', 'LMP3', 'LMGT3', 'GTE', 'Garage 56'];

const CLASS_TEXT: Record<CarClass, string> = {
  Hypercar: 'text-orange-400',
  LMP2: 'text-blue-400',
  LMP3: 'text-violet-400',
  LMGT3: 'text-emerald-400',
  GTE: 'text-amber-300',
  'Garage 56': 'text-fuchsia-400',
};

const CLASS_BAR: Record<CarClass, string> = {
  Hypercar: 'bg-orange-400',
  LMP2: 'bg-blue-400',
  LMP3: 'bg-violet-400',
  LMGT3: 'bg-emerald-400',
  GTE: 'bg-amber-300',
  'Garage 56': 'bg-fuchsia-400',
};

export function DriverProgressView({
  driverProfile,
  track,
  onResetProfile,
  onImportProfile,
  onInspectTelemetryCorner,
  onStartDemo,
  onOpenSimBridge,
}: DriverProgressViewProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    tone: 'ok' | 'err';
    message: string;
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const history = driverProfile.historyLog ?? [];
  const cornerEntries = useMemo(() => {
    const entries = Object.values(driverProfile.cornerMemory ?? {});
    return entries.sort((a, b) => a.mastery - b.mastery);
  }, [driverProfile.cornerMemory]);

  const trendStats = useMemo(() => {
    if (history.length < 2) return null;
    const first = history[0];
    const latest = history[history.length - 1];
    return {
      deltaGainSec: Math.round((first.avgDeltaSec - latest.avgDeltaSec) * 100) / 100,
      trailGain: Math.round(latest.avgTrailBrakeScore - first.avgTrailBrakeScore),
      consGain: Math.round(latest.brakingConsistencyPct - first.brakingConsistencyPct),
    };
  }, [history]);

  const handleExportProfileJson = () => {
    const blob = new Blob([JSON.stringify(driverProfile, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `apexengineer_driver_profile_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseImportedDriverProfileJson(text);
      if (!parsed.ok) {
        setImportFeedback({ tone: 'err', message: parsed.error });
        return;
      }
      onImportProfile?.(parsed.profile);
      setImportFeedback({
        tone: 'ok',
        message: `Restored backup (${parsed.profile.habits.lapsAnalyzed} laps, ${Object.keys(parsed.profile.cornerMemory ?? {}).length} corners).`,
      });
    } catch {
      setImportFeedback({
        tone: 'err',
        message: 'Could not read the selected backup file.',
      });
    }
  };

  const chartW = 720;
  const chartH = 210;
  const padX = 38;
  const padY = 22;
  const innerW = chartW - padX * 2;
  const innerH = chartH - padY * 2;

  const deltaValues = history.map((h) => h.avgDeltaSec);
  const minDelta = deltaValues.length ? Math.min(-0.5, ...deltaValues) : -0.5;
  const maxDelta = deltaValues.length ? Math.max(2.5, ...deltaValues) : 2.5;
  const deltaSpan = Math.max(0.5, maxDelta - minDelta);

  const buildPolyline = (getter: (i: number) => number, yMin: number, ySpan: number) => {
    if (history.length === 0) return '';
    return history
      .map((_, i) => {
        const x =
          history.length === 1
            ? padX + innerW / 2
            : padX + (i / (history.length - 1)) * innerW;
        const val = getter(i);
        const norm = Math.max(0, Math.min(1, (val - yMin) / Math.max(0.01, ySpan)));
        const y = padY + (1 - norm) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const trailPoints = buildPolyline((i) => history[i].avgTrailBrakeScore, 40, 60);
  const consPoints = buildPolyline((i) => history[i].brakingConsistencyPct, 40, 60);
  const deltaPoints = buildPolyline((i) => history[i].avgDeltaSec, minDelta, deltaSpan);

  return (
    <div className="space-y-8" data-testid="driver-progress-view">
      {/* Header & Profile Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-100">
            Progress
          </h1>
          <p className="mt-1 text-[13px] text-slate-400">
            <span className="font-medium text-cyan-300 capitalize">{driverProfile.skillTier}</span>
            {' · '}How your braking, consistency, and lap pace are improving at {track.name}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFileChange}
            className="hidden"
            aria-label="Upload driver profile JSON backup"
            data-testid="import-driver-profile-input"
          />
          {onImportProfile && (
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              data-testid="import-driver-profile-btn"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.05] hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Import</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportProfileJson}
            data-testid="export-driver-profile-btn"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.05] hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>Export JSON</span>
          </button>

          {confirmReset ? (
            <div className="inline-flex h-8 items-center gap-2 rounded-lg bg-rose-500/15 px-3">
              <span className="text-xs text-rose-200">Erase history?</span>
              <button
                type="button"
                data-testid="confirm-reset-profile-btn"
                onClick={() => {
                  onResetProfile();
                  setConfirmReset(false);
                }}
                className="rounded bg-rose-500 px-2 py-0.5 text-xs font-semibold text-slate-950 hover:bg-rose-400 cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="text-xs text-slate-300 hover:text-slate-100 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              data-testid="reset-driver-profile-btn"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-400 hover:border-rose-500/40 hover:text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Then vs Now Compound Memory Summary */}
      {(() => {
        const thenVsNow = computeThenVsNowSummary(driverProfile);
        return (
          <section
            data-testid="progress-then-vs-now"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-[#0F141E] px-5 py-4"
          >
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-cyan-300">Then vs Now</div>
              <p className="mt-1 text-sm font-medium text-slate-100">{thenVsNow.headline}</p>
              <p className="mt-0.5 text-xs text-slate-400">{thenVsNow.subline}</p>
            </div>
            {thenVsNow.hasComparison && thenVsNow.metrics.length > 0 && (
              <div className="flex flex-wrap items-center gap-6 font-mono tabular-nums shrink-0">
                {thenVsNow.metrics.map((m) => (
                  <div key={m.label}>
                    <div className="font-sans text-[11px] text-slate-400">{m.label}</div>
                    <div
                      className={`mt-0.5 text-base font-bold ${
                        m.improved ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {m.deltaText}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {importFeedback && (
        <div
          role="status"
          data-testid="import-profile-status"
          className={`flex items-center justify-between rounded-lg px-4 py-2.5 text-xs ${
            importFeedback.tone === 'ok'
              ? 'bg-emerald-500/10 text-emerald-200'
              : 'bg-rose-500/10 text-rose-200'
          }`}
        >
          <span>{importFeedback.message}</span>
          <button
            type="button"
            onClick={() => setImportFeedback(null)}
            className="text-xs opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Flat Hairline KPI Row */}
      <div className="grid grid-cols-2 gap-6 border-b border-white/[0.06] pb-7 sm:grid-cols-4 sm:gap-8">
        <div>
          <div className="text-xs text-slate-400">Laps Analyzed</div>
          <div
            className="mt-1.5 font-mono text-3xl font-bold text-slate-100 tabular-nums"
            data-testid="progress-laps-analyzed"
          >
            {driverProfile.habits.lapsAnalyzed}
          </div>
          <div className="mt-1 text-xs text-slate-500">{history.length} logged snapshots</div>
        </div>

        <div>
          <div className="text-xs text-slate-400">Avg Gap vs Ref</div>
          <div className="mt-1.5 font-mono text-3xl font-bold text-cyan-300 tabular-nums">
            {driverProfile.habits.avgDeltaSec >= 0 ? '+' : ''}
            {driverProfile.habits.avgDeltaSec.toFixed(2)}s
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {trendStats
              ? `${trendStats.deltaGainSec >= 0 ? `Improved -${trendStats.deltaGainSec.toFixed(2)}s` : `+${Math.abs(trendStats.deltaGainSec).toFixed(2)}s vs first lap`}`
              : 'Complete 2+ laps for trend'}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">Braking Consistency</div>
          <div className="mt-1.5 font-mono text-3xl font-bold text-emerald-400 tabular-nums">
            {driverProfile.habits.brakingConsistencyPct}%
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {driverProfile.habits.lockupCount} lockups · {driverProfile.habits.lateBrakeCount} late brakes
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">Trail-Brake Score</div>
          <div className="mt-1.5 font-mono text-3xl font-bold text-amber-300 tabular-nums">
            {driverProfile.habits.avgTrailBrakeScore}
            <span className="text-base font-normal text-slate-500">/100</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {driverProfile.habits.exitSnapCount} exit snaps · {driverProfile.habits.offTrackCount} off-tracks
          </div>
        </div>
      </div>

      {/* Main Split: Progression Chart + Weakest Corners — no dashed inner boxes */}
      <div className="grid grid-cols-1 gap-8 border-b border-white/[0.06] pb-8 lg:grid-cols-12">
        <section className="flex flex-col lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-100">
              Technique Trend
            </h2>
            <div className="flex items-center gap-4 text-xs text-slate-500">
              <span className="text-emerald-400">― Consistency</span>
              <span className="text-amber-300">― Trail-Brake</span>
              <span className="text-cyan-400">--- Delta</span>
            </div>
          </div>

          {history.length === 0 ? (
            <div
              data-testid="progress-chart-empty"
              className="flex min-h-[168px] flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-6 py-8 text-center"
            >
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-200">No trend snapshots yet</p>
                <p className="max-w-sm text-xs text-slate-400">
                  Complete laps in your sim or run a quick demo lap to plot consistency, trail-braking, and delta curves.
                </p>
              </div>
              {(onStartDemo || onOpenSimBridge) && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {onStartDemo && (
                    <button
                      type="button"
                      onClick={onStartDemo}
                      data-testid="dna-empty-demo-btn"
                      className="inline-flex h-8 items-center rounded-lg bg-cyan-500 px-3 text-xs font-semibold text-slate-950 hover:bg-cyan-400 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      Run Demo Lap
                    </button>
                  )}
                  {onOpenSimBridge && (
                    <button
                      type="button"
                      onClick={onOpenSimBridge}
                      data-testid="dna-empty-connect-btn"
                      className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.08] cursor-pointer whitespace-nowrap transition-colors"
                    >
                      Connect Sim
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-[#0A0E16] p-4">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="h-52 w-full"
                role="img"
                aria-label="Driver consistency, trail braking, and lap delta progression chart"
              >
                {[0.25, 0.5, 0.75].map((frac) => {
                  const y = padY + frac * innerH;
                  return (
                    <line
                      key={frac}
                      x1={padX}
                      y1={y}
                      x2={chartW - padX}
                      y2={y}
                      stroke="#1B2230"
                      strokeDasharray="3 3"
                    />
                  );
                })}
                {history.length > 1 && (
                  <>
                    <polyline fill="none" stroke="#34D399" strokeWidth="2.4" points={consPoints} />
                    <polyline fill="none" stroke="#FCD34D" strokeWidth="2.2" points={trailPoints} />
                    <polyline
                      fill="none"
                      stroke="#22D3EE"
                      strokeWidth="2"
                      strokeDasharray="5 3"
                      points={deltaPoints}
                    />
                  </>
                )}
                {history.map((snap, i) => {
                  const x =
                    history.length === 1
                      ? padX + innerW / 2
                      : padX + (i / (history.length - 1)) * innerW;
                  const consY =
                    padY + (1 - Math.max(0, Math.min(1, (snap.brakingConsistencyPct - 40) / 60))) * innerH;
                  return (
                    <circle
                      key={`${snap.timestampMs}-${i}`}
                      cx={x}
                      cy={consY}
                      r={history.length > 35 ? 2.2 : 3.5}
                      fill="#34D399"
                    />
                  );
                })}
                <text x={4} y={padY + 4} className="fill-slate-500 font-mono text-[10px]">
                  100%
                </text>
                <text x={4} y={chartH - padY + 4} className="fill-slate-500 font-mono text-[10px]">
                  40%
                </text>
              </svg>
            </div>
          )}
        </section>

        <section className="flex flex-col lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-100">
              Where to Find Time
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {cornerEntries.length} corners
            </span>
          </div>

          {cornerEntries.length === 0 ? (
            <div className="flex min-h-[168px] flex-1 flex-col items-center justify-center gap-1 border-t border-white/[0.06] py-6 text-center">
              <p className="text-sm font-medium text-slate-300">Unlocks after Lap 1</p>
              <p className="max-w-xs text-xs text-slate-500">
                Weakest turns sort here automatically by time lost.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {cornerEntries.slice(0, 5).map((c) => {
                const trk = getTrackById(c.trackId);
                const cornerDef = trk.corners.find((item) => item.id === c.cornerId);
                const label = cornerDef ? `T${cornerDef.number} ${cornerDef.name}` : c.cornerId;
                const masteryPct = Math.round(c.mastery * 100);
                return (
                  <div
                    key={`${c.trackId}:${c.cornerId}`}
                    className="space-y-2 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-slate-100">{label}</span>
                        <span className="ml-2 text-xs text-slate-500">{trk.name}</span>
                      </div>
                      {onInspectTelemetryCorner && (
                        <button
                          type="button"
                          onClick={() => onInspectTelemetryCorner(c.trackId, c.cornerId)}
                          className="shrink-0 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer whitespace-nowrap"
                        >
                          Inspect →
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                        <div
                          className={`h-full rounded-full ${
                            masteryPct >= 75
                              ? 'bg-emerald-400'
                              : masteryPct >= 50
                                ? 'bg-amber-400'
                                : 'bg-rose-400'
                          }`}
                          style={{ width: `${masteryPct}%` }}
                        />
                      </div>
                      <span className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                        {masteryPct}% · Trail {c.avgTrailScore}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 5-Class LMU Readiness — hairline divided columns, zero nested boxes */}
      <section className="border-b border-white/[0.06] pb-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Class Mastery
          </h2>
          <span className="text-xs text-slate-500">Hypercar · LMP2 · LMP3 · LMGT3 · GTE · Garage 56</span>
        </div>

        {ALL_CLASSES.some((cls) => Boolean(driverProfile.classStats?.[cls])) ? (
        <div
          className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-6 lg:gap-0 lg:divide-x lg:divide-white/[0.06]"
          data-testid="progress-class-grid"
        >
          {ALL_CLASSES.map((cls, idx) => {
            const st = driverProfile.classStats?.[cls];
            const classText = CLASS_TEXT[cls];
            const classBar = CLASS_BAR[cls];
            const exampleCar = CARS.find((c) => c.carClass === cls) ?? CARS[0];
            return (
              <div
                key={cls}
                data-testid={`class-stat-${cls}`}
                className={`space-y-2 ${idx > 0 ? 'lg:pl-5' : ''} ${idx < ALL_CLASSES.length - 1 ? 'lg:pr-5' : ''}`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-sm font-semibold ${classText}`}>{cls}</span>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {st ? `${st.lapsAnalyzed}L` : '0L'}
                  </span>
                </div>
                <div className="truncate text-xs text-slate-500">{exampleCar.name}</div>
                {st ? (
                  <>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={`h-full rounded-full ${classBar}`}
                        style={{ width: `${st.brakingConsistencyPct}%` }}
                      />
                    </div>
                    <div className="space-y-1 pt-1 font-mono text-xs text-slate-300 tabular-nums">
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-500">Delta</span>
                        <span>{st.avgDeltaSec >= 0 ? `+${st.avgDeltaSec.toFixed(2)}s` : `${st.avgDeltaSec.toFixed(2)}s`}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-500">Consistency</span>
                        <span className="text-emerald-400">{st.brakingConsistencyPct}%</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-500">Trail</span>
                        <span className="text-amber-300">{st.avgTrailBrakeScore}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="pt-1 text-xs text-slate-500">No laps yet</div>
                )}
              </div>
            );
          })}
        </div>
        ) : (
          <div
            data-testid="progress-class-grid"
            className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3.5 text-xs text-slate-400"
          >
            Drive a lap in any class (Hypercar, LMP2, LMP3, LMGT3, or GTE) to unlock per-class pace and trail-braking scores.
          </div>
        )}
      </section>

      {/* Strengths & Focus — clean 2-column hairline lists */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 font-display text-base font-semibold text-emerald-400">
            Learned Strengths
          </h2>
          <ul className="divide-y divide-white/[0.05] text-sm text-slate-200">
            {driverProfile.learnedStrengths.map((s) => (
              <li key={s} className="py-3 first:pt-0">
                {s}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-3 font-display text-base font-semibold text-amber-300">
            Focus Next
          </h2>
          <ul className="divide-y divide-white/[0.05] text-sm text-slate-200">
            {driverProfile.learnedWeaknesses.map((w) => (
              <li key={w} className="py-3 first:pt-0">
                {w}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
