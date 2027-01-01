import { useState, useMemo, useEffect, useId, useRef } from 'react';
import { Activity, Download, Play, Sparkles, Target, Volume2, ZoomIn, Maximize2 } from 'lucide-react';
import { extractAndPublishAiStatus } from '../utils/aiStatus';
import type {
  CarProfile,
  CarSetup,
  CornerComparison,
  LapRecord,
  ReferenceSample,
  TelemetryFrame,
  TrackProfile,
} from '../types/telemetry';
import {
  analyzeLapByCorners,
  evaluateDriverSkillMetrics,
  formatDelta,
  formatLapTime,
} from '../engine/coachRules';
import {
  FULL_LAP_DOMAIN,
  buildLiveStreamSeries,
  computeCornerZoomDomain,
  computeDeltaTraceSeries,
  findNearestIndexByPct,
  lapFramesToReferenceSamples,
  projectPctToSvgX,
  sampleReferencePedalAtPct,
  svgRatioToPct,
} from '../engine/telemetryWorkbook';
import { interpolateTrackPose } from '../engine/trackMapRadar';
import {
  buildLapTelemetryCsv,
  computeBrakingPhaseScore,
  computeMiniSectorSegments,
} from '../engine/hmiAudio';
import { formatBrakeDeltaMeters, formatBrakeDeltaNote } from '../utils/formatters';
import { ProTelemetryInsights } from './ProTelemetryInsights';

interface TelemetryLabViewProps {
  simName: string;
  track: TrackProfile;
  car: CarProfile;
  setup: CarSetup;
  lap: LapRecord;
  recordedLap?: LapRecord | null;
  sessionLaps?: LapRecord[];
  liveFrame?: TelemetryFrame | null;
  liveFrames?: TelemetryFrame[];
  isLiveActive?: boolean;
  onToggleLive?: () => void;
  initialCornerId?: string | null;
  referenceSamples: ReferenceSample[];
  language?: 'en';
  onSpeakText: (text: string) => void;
}

interface AiLapAnalysis {
  headline?: string;
  spokenSummary?: string;
  topTimeLossCorners?: Array<{
    cornerName: string;
    diagnosis: string;
    fix: string;
  }>;
  setupTweaks?: string[];
}

export function TelemetryLabView({
  simName,
  track,
  car,
  setup,
  lap,
  recordedLap = null,
  sessionLaps = [],
  liveFrame = null,
  liveFrames = [],
  isLiveActive = false,
  onToggleLive,
  initialCornerId = null,
  referenceSamples,
  language = 'en',
  onSpeakText,
}: TelemetryLabViewProps) {
  const [lapSource, setLapSource] = useState<'live' | 'recorded' | 'sample'>(() =>
    isLiveActive && !initialCornerId
      ? 'live'
      : recordedLap && recordedLap.frames.length >= 20
        ? 'recorded'
        : 'sample'
  );
  const manualSourceRef = useRef(Boolean(initialCornerId));
  const prevLiveActiveRef = useRef(isLiveActive);
  const [compareTarget, setCompareTarget] = useState<string>('pro');
  const [selectedCornerId, setSelectedCornerId] = useState<string>(
    initialCornerId || (track.corners[0]?.id ?? '')
  );
  const [traceScope, setTraceScope] = useState<'lap' | 'corner'>('lap');
  const [showAdvancedChannels, setShowAdvancedChannels] = useState(false);
  const showSteeringTrace = showAdvancedChannels;
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const [liveHoverIdx, setLiveHoverIdx] = useState<number | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiLapAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const clipPrefix = useId().replace(/:/g, '');

  const hasRecordedLap = Boolean(recordedLap && recordedLap.frames.length >= 20);

  useEffect(() => {
    if (!prevLiveActiveRef.current && isLiveActive && !manualSourceRef.current) {
      setLapSource('live');
    }
    prevLiveActiveRef.current = isLiveActive;
  }, [isLiveActive]);

  const comparableSessionLaps = useMemo(
    () => sessionLaps.filter((l) => l.frames.length >= 20),
    [sessionLaps]
  );

  const sessionBestLap = useMemo(() => {
    if (comparableSessionLaps.length === 0) return null;
    const valid = comparableSessionLaps.filter((l) => l.valid);
    const pool = valid.length > 0 ? valid : comparableSessionLaps;
    return [...pool].sort((a, b) => a.lapTimeSec - b.lapTimeSec)[0] ?? null;
  }, [comparableSessionLaps]);

  const { activeReferenceSamples, compareLabel, compareLapTimeSec } = useMemo(() => {
    if (compareTarget === 'best' && sessionBestLap) {
      const converted = lapFramesToReferenceSamples(sessionBestLap.frames);
      if (converted.length >= 10) {
        return {
          activeReferenceSamples: converted,
          compareLabel: `Session Best (L${sessionBestLap.lapNumber})`,
          compareLapTimeSec: sessionBestLap.lapTimeSec,
        };
      }
    } else if (compareTarget.startsWith('lap:')) {
      const targetNum = Number(compareTarget.slice(4));
      const found = comparableSessionLaps.find((l) => l.lapNumber === targetNum);
      if (found) {
        const converted = lapFramesToReferenceSamples(found.frames);
        if (converted.length >= 10) {
          return {
            activeReferenceSamples: converted,
            compareLabel: `Session Lap ${found.lapNumber}`,
            compareLapTimeSec: found.lapTimeSec,
          };
        }
      }
    }
    return {
      activeReferenceSamples: referenceSamples,
      compareLabel: 'Pro Ref',
      compareLapTimeSec: track.referenceLapTimeSec,
    };
  }, [compareTarget, sessionBestLap, comparableSessionLaps, referenceSamples, track.referenceLapTimeSec]);

  useEffect(() => {
    setSelectedCornerId(initialCornerId || (track.corners[0]?.id ?? ''));
    setAiAnalysis(null);
    setAnalyzeError(null);
  }, [track.id, track.corners, initialCornerId]);

  useEffect(() => {
    if (!hasRecordedLap && lapSource === 'recorded') {
      setLapSource('sample');
    }
  }, [hasRecordedLap, lapSource]);

  const activeLap =
    lapSource === 'recorded' && hasRecordedLap && recordedLap
      ? recordedLap
      : lapSource === 'live' && hasRecordedLap && recordedLap
        ? recordedLap
        : lap;

  const effectiveLiveFrames = useMemo(() => {
    if (liveFrames.length > 0) return liveFrames;
    if (liveFrame && isLiveActive) return [liveFrame];
    return [];
  }, [liveFrames, liveFrame, isLiveActive]);

  const liveSeries = useMemo(
    () => buildLiveStreamSeries(effectiveLiveFrames, activeReferenceSamples, 120),
    [effectiveLiveFrames, activeReferenceSamples]
  );

  const cornerComparisons = useMemo<CornerComparison[]>(() => {
    return analyzeLapByCorners(activeLap.frames, activeReferenceSamples, track);
  }, [activeLap.frames, activeReferenceSamples, track]);

  const skillMetrics = useMemo(() => {
    return evaluateDriverSkillMetrics(activeLap.frames, cornerComparisons, language);
  }, [activeLap.frames, cornerComparisons, language]);

  const selectedCorner =
    track.corners.find((c) => c.id === selectedCornerId) ?? track.corners[0];
  const selectedComparison =
    cornerComparisons.find((c) => c.cornerId === selectedCorner?.id) ?? cornerComparisons[0];

  const domain = useMemo(
    () =>
      traceScope === 'corner' && selectedCorner
        ? computeCornerZoomDomain(selectedCorner, 0.035, 0.09)
        : FULL_LAP_DOMAIN,
    [traceScope, selectedCorner]
  );

  const deltaSeries = useMemo(
    () => computeDeltaTraceSeries(activeLap.frames, activeReferenceSamples, track.lengthKm),
    [activeLap.frames, activeReferenceSamples, track.lengthKm]
  );

  const width = 960;
  const speedHeight = 136;
  const deltaHeight = 82;
  const pedalHeight = 114;

  const userSpeedPath = useMemo(() => {
    if (activeLap.frames.length === 0) return '';
    return activeLap.frames
      .map((f, idx) => {
        const x = projectPctToSvgX(f.lapDistPct, domain, width);
        const y =
          speedHeight -
          (Math.min(car.topSpeedKmh + 10, f.speedKmh) / (car.topSpeedKmh + 15)) *
            (speedHeight - 16) -
          8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [activeLap.frames, car.topSpeedKmh, domain]);

  const refSpeedPath = useMemo(() => {
    if (activeReferenceSamples.length === 0) return '';
    return activeReferenceSamples
      .map((r, idx) => {
        const x = projectPctToSvgX(r.pct, domain, width);
        const y =
          speedHeight -
          (Math.min(car.topSpeedKmh + 10, r.speedKmh) / (car.topSpeedKmh + 15)) *
            (speedHeight - 16) -
          8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [activeReferenceSamples, car.topSpeedKmh, domain]);

  const deltaTPath = useMemo(() => {
    if (deltaSeries.points.length === 0) return '';
    const midY = deltaHeight / 2;
    const halfAmp = (deltaHeight - 18) / 2;
    const scale = Math.max(0.25, deltaSeries.maxAbsDeltaSec);
    return deltaSeries.points
      .map((pt, idx) => {
        const x = projectPctToSvgX(pt.pct, domain, width);
        // Negative delta = faster than ref -> plot ABOVE zero baseline cleanly
        const y = midY + (pt.deltaSec / scale) * halfAmp;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [deltaSeries, domain]);

  const userThrottlePath = useMemo(() => {
    if (activeLap.frames.length === 0) return '';
    return activeLap.frames
      .map((f, idx) => {
        const x = projectPctToSvgX(f.lapDistPct, domain, width);
        const y = pedalHeight - f.throttle * (pedalHeight - 16) - 8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [activeLap.frames, domain]);

  const refThrottlePath = useMemo(() => {
    if (activeReferenceSamples.length === 0) return '';
    return activeReferenceSamples
      .map((r, idx) => {
        const x = projectPctToSvgX(r.pct, domain, width);
        const y = pedalHeight - r.throttle * (pedalHeight - 16) - 8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [activeReferenceSamples, domain]);

  const userBrakePath = useMemo(() => {
    if (activeLap.frames.length === 0) return '';
    return activeLap.frames
      .map((f, idx) => {
        const x = projectPctToSvgX(f.lapDistPct, domain, width);
        const y = pedalHeight - f.brake * (pedalHeight - 16) - 8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [activeLap.frames, domain]);

  const refBrakePath = useMemo(() => {
    if (activeReferenceSamples.length === 0) return '';
    return activeReferenceSamples
      .map((r, idx) => {
        const x = projectPctToSvgX(r.pct, domain, width);
        const y = pedalHeight - r.brake * (pedalHeight - 16) - 8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [activeReferenceSamples, domain]);

  const userSteerPath = useMemo(() => {
    if (activeLap.frames.length === 0) return '';
    return activeLap.frames
      .map((f, idx) => {
        const x = projectPctToSvgX(f.lapDistPct, domain, width);
        const normSteer = Math.max(-1, Math.min(1, f.steeringRad / 0.65));
        const y = pedalHeight / 2 - normSteer * ((pedalHeight - 20) / 2);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [activeLap.frames, domain]);

  const hoverUserFrame = useMemo(() => {
    if (hoverPct === null || activeLap.frames.length === 0) return null;
    const idx = findNearestIndexByPct(activeLap.frames, hoverPct);
    return idx >= 0 ? activeLap.frames[idx] : null;
  }, [hoverPct, activeLap.frames]);

  const hoverRefSample = useMemo(() => {
    if (hoverPct === null || activeReferenceSamples.length === 0) return null;
    return sampleReferencePedalAtPct(activeReferenceSamples, hoverPct);
  }, [hoverPct, activeReferenceSamples]);

  const hoverDeltaSec = useMemo(() => {
    if (hoverPct === null || deltaSeries.points.length === 0) return null;
    const idx = findNearestIndexByPct(deltaSeries.points, hoverPct);
    return idx >= 0 ? deltaSeries.points[idx].deltaSec : null;
  }, [hoverPct, deltaSeries.points]);

  const hoverSvgX = hoverPct !== null ? projectPctToSvgX(hoverPct, domain, width) : null;

  const activeCursorPct = hoverPct ?? selectedCorner?.apexPct ?? 0;
  const activeCursorPose = useMemo(
    () => interpolateTrackPose(track, activeCursorPct),
    [track, activeCursorPct]
  );
  const selectedCornerPose = useMemo(
    () => (selectedCorner ? interpolateTrackPose(track, selectedCorner.apexPct) : null),
    [track, selectedCorner]
  );

  const miniSectorSegments = useMemo(() => {
    const frames = activeLap?.frames ?? [];
    return computeMiniSectorSegments(frames, 24).map((seg) => {
      const p0 = interpolateTrackPose(track, seg.startPct);
      const pm = interpolateTrackPose(track, (seg.startPct + seg.endPct) / 2);
      const p1 = interpolateTrackPose(track, seg.endPct);
      return {
        ...seg,
        pathD: `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} L ${pm.x.toFixed(1)} ${pm.y.toFixed(1)} L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
      };
    });
  }, [activeLap?.frames, track]);

  const selectedBrakingScore = useMemo(
    () => (selectedComparison ? computeBrakingPhaseScore(selectedComparison) : null),
    [selectedComparison]
  );

  const handleExportCsv = () => {
    const frames = activeLap?.frames ?? [];
    if (frames.length === 0) return;
    const label = `${track.id}-lap-${activeLap.lapNumber}`;
    const csv = buildLapTelemetryCsv(frames, label);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `apex-telemetry-${label}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Rolling real-time SVG paths + live track/corner sync
  const liveSpeedPath = useMemo(() => {
    if (liveSeries.points.length === 0) return '';
    return liveSeries.points
      .map((pt, idx) => {
        const x = pt.xNorm * width;
        const y =
          speedHeight -
          (Math.min(car.topSpeedKmh + 10, pt.speedKmh) / (car.topSpeedKmh + 15)) *
            (speedHeight - 16) -
          8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [liveSeries.points, car.topSpeedKmh]);

  const liveRefSpeedPath = useMemo(() => {
    if (liveSeries.points.length === 0) return '';
    return liveSeries.points
      .map((pt, idx) => {
        const x = pt.xNorm * width;
        const y =
          speedHeight -
          (Math.min(car.topSpeedKmh + 10, pt.refSpeedKmh) / (car.topSpeedKmh + 15)) *
            (speedHeight - 16) -
          8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [liveSeries.points, car.topSpeedKmh]);

  const liveDeltaPath = useMemo(() => {
    if (liveSeries.points.length === 0) return '';
    const midY = deltaHeight / 2;
    const halfAmp = (deltaHeight - 18) / 2;
    const scale = Math.max(0.25, liveSeries.maxAbsDeltaSec);
    return liveSeries.points
      .map((pt, idx) => {
        const x = pt.xNorm * width;
        const y = midY + (pt.deltaSec / scale) * halfAmp;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [liveSeries]);

  const liveThrottlePath = useMemo(() => {
    if (liveSeries.points.length === 0) return '';
    return liveSeries.points
      .map((pt, idx) => {
        const x = pt.xNorm * width;
        const y = pedalHeight - pt.throttle * (pedalHeight - 16) - 8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [liveSeries.points]);

  const liveBrakePath = useMemo(() => {
    if (liveSeries.points.length === 0) return '';
    return liveSeries.points
      .map((pt, idx) => {
        const x = pt.xNorm * width;
        const y = pedalHeight - pt.brake * (pedalHeight - 16) - 8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [liveSeries.points]);

  const liveFrontSlipPath = useMemo(() => {
    if (liveSeries.points.length === 0) return '';
    return liveSeries.points
      .map((pt, idx) => {
        const x = pt.xNorm * width;
        const y = pedalHeight - Math.min(1, pt.frontWheelSlip) * (pedalHeight - 16) - 8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [liveSeries.points]);

  const liveSteerPath = useMemo(() => {
    if (liveSeries.points.length === 0) return '';
    return liveSeries.points
      .map((pt, idx) => {
        const x = pt.xNorm * width;
        const normSteer = Math.max(-1, Math.min(1, pt.steeringDeg / 37));
        const y = pedalHeight / 2 - normSteer * ((pedalHeight - 20) / 2);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [liveSeries.points]);

  const liveHoverPoint = useMemo(() => {
    if (liveHoverIdx === null || liveSeries.points.length === 0) return null;
    const clamped = Math.max(0, Math.min(liveSeries.points.length - 1, liveHoverIdx));
    return liveSeries.points[clamped] ?? null;
  }, [liveHoverIdx, liveSeries.points]);

  const currentLivePct = liveHoverPoint?.lapDistPct ?? liveFrame?.lapDistPct ?? 0;
  const currentLivePose = useMemo(
    () => interpolateTrackPose(track, currentLivePct),
    [track, currentLivePct]
  );

  const liveContextCorner = useMemo(() => {
    if (track.corners.length === 0) return null;
    const active = track.corners.find(
      (c) => currentLivePct >= c.startPct - 0.01 && currentLivePct <= c.exitPct + 0.01
    );
    if (active) return { corner: active, isInside: true };
    const upcoming =
      track.corners.find((c) => c.startPct > currentLivePct) ?? track.corners[0];
    return { corner: upcoming, isInside: false };
  }, [track.corners, currentLivePct]);

  const liveContextCornerPose = useMemo(
    () =>
      liveContextCorner ? interpolateTrackPose(track, liveContextCorner.corner.apexPct) : null,
    [track, liveContextCorner]
  );

  const handleAnalyzeLap = async () => {
    setIsAnalyzing(true);
    setAnalyzeError(null);
    try {
      const resp = await fetch('/api/coach/analyze-lap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simName,
          trackName: track.name,
          carName: car.name,
          lapTimeFormatted: formatLapTime(activeLap.lapTimeSec),
          cornerComparisons,
          setup,
        }),
      });
      const data = await resp.json();
      extractAndPublishAiStatus(resp.status, data);
      if (!resp.ok) {
        setAnalyzeError(data.error || 'Could not analyze lap telemetry.');
      } else {
        setAiAnalysis(data);
      }
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Network error analyzing lap.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const renderTireTempTone = (tempC: number) => {
    const [optMin, optMax] = car.optimalTireTempRange;
    if (tempC < optMin - 8) return 'text-sky-400';
    if (tempC > optMax + 8) return 'text-rose-400';
    if (tempC > optMax) return 'text-amber-400';
    return 'text-emerald-400';
  };

  return (
    <div className="flex flex-col gap-6" data-testid="telemetry-lab-view">
      {/* Top Lap Summary & Real-Time / Historical Telemetry Section */}
      <section className="rounded-xl border border-white/[0.06] bg-[#101520] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-100">
                {lapSource === 'live'
                  ? 'Live Lap Analysis'
                  : 'Lap Analysis & Corner Coaching'}
              </h1>
              {isLiveActive && (
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                  LIVE · {Math.round(liveFrame?.speedKmh ?? 0)} km/h
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {track.name} · {car.name} ·{' '}
              {lapSource === 'live'
                ? `${isLiveActive ? 'Streaming live channels' : 'Standby / Ready for telemetry'} (${liveSeries.points.length} frames buffered)`
                : lapSource === 'recorded' && hasRecordedLap
                  ? `Recorded Driver Lap ${activeLap.lapNumber}`
                  : `Practice Sample Lap ${activeLap.lapNumber}`}{' '}
              vs {compareLabel} ({formatLapTime(compareLapTimeSec)})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!activeLap?.frames || activeLap.frames.length === 0}
              data-testid="export-lap-csv-btn"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              <span>Export CSV</span>
            </button>

            {/* A/B Baseline Comparison Switcher */}
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <span>Compare vs</span>
              <select
                aria-label="Compare reference baseline"
                data-testid="telemetry-compare-select"
                value={compareTarget}
                onChange={(e) => setCompareTarget(e.target.value)}
                className="h-8 rounded-lg border border-white/[0.08] bg-[#0A0E16] px-2.5 text-xs font-medium text-slate-200 focus:border-cyan-400 focus:outline-none cursor-pointer"
              >
                <option value="pro">Pro Reference ({formatLapTime(track.referenceLapTimeSec)})</option>
                {sessionBestLap && (
                  <option value="best">
                    Session Best · L{sessionBestLap.lapNumber} ({formatLapTime(sessionBestLap.lapTimeSec)})
                  </option>
                )}
                {comparableSessionLaps.map((sl) => (
                  <option key={sl.lapNumber} value={`lap:${sl.lapNumber}`}>
                    Session Lap {sl.lapNumber} ({formatLapTime(sl.lapTimeSec)})
                  </option>
                ))}
              </select>
            </label>

            {/* Telemetry Source Switcher */}
            <div
              className="inline-flex rounded-lg bg-[#0A0E16] p-0.5 text-xs"
              role="tablist"
              aria-label="Telemetry source"
            >
              <button
                type="button"
                role="tab"
                aria-selected={lapSource === 'live'}
                data-testid="source-live-btn"
                onClick={() => {
                  manualSourceRef.current = true;
                  setLapSource('live');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  lapSource === 'live'
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isLiveActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                  }`}
                />
                <span>Live Stream</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={lapSource === 'recorded'}
                disabled={!hasRecordedLap}
                data-testid="source-recorded-btn"
                onClick={() => {
                  manualSourceRef.current = true;
                  setLapSource('recorded');
                }}
                title={
                  hasRecordedLap
                    ? 'Compare your last completed driven lap'
                    : 'Complete 1 full lap to unlock recorded trace'
                }
                className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                  lapSource === 'recorded' && hasRecordedLap
                    ? 'bg-cyan-400/20 text-cyan-200'
                    : hasRecordedLap
                      ? 'text-slate-400 hover:text-slate-200 cursor-pointer'
                      : 'text-slate-600 cursor-not-allowed'
                }`}
              >
                Last Driven Lap
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={lapSource === 'sample'}
                data-testid="source-sample-btn"
                onClick={() => {
                  manualSourceRef.current = true;
                  setLapSource('sample');
                }}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  lapSource === 'sample'
                    ? 'bg-cyan-400/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Practice Sample
              </button>
            </div>

            <button
              type="button"
              onClick={handleAnalyzeLap}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-400 px-3.5 py-1.5 font-sans text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isAnalyzing ? 'Analyzing Lap...' : 'AI Engineer Debrief'}</span>
            </button>
          </div>
        </div>

        {lapSource === 'live' ? (
          <div className="mt-4 flex flex-col gap-4" data-testid="live-telemetry-panel">
            {/* Standby prompt when neither sim UDP/LMU nor Practice Demo is running */}
            {!isLiveActive && liveSeries.points.length === 0 && (
              <div
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-[#0A0E16] px-4 py-3.5"
                data-testid="live-telemetry-standby"
              >
                <div className="flex items-start gap-3">
                  <Activity className="mt-0.5 h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <div>
                    <div className="font-display text-sm font-semibold text-slate-100">
                      Real-Time Telemetry Standby — Waiting for On-Track Signal
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Drive out of the pit lane in {simName} (UDP :5606 / LMU REST / Shared Memory) or start the built-in Practice Demo to stream rolling speed, Δt, pedal, wheel slip, G-force, and tire temperatures live.
                    </p>
                  </div>
                </div>
                {onToggleLive && (
                  <button
                    type="button"
                    data-testid="telemetry-start-demo-btn"
                    onClick={onToggleLive}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3.5 py-2 font-sans text-xs font-semibold text-slate-950 hover:bg-cyan-300 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Start Practice Demo</span>
                  </button>
                )}
              </div>
            )}

            {/* 6-Cell Live Telemetry KPI Strip */}
            {liveFrame && (
              <div
                className="grid grid-cols-2 divide-y divide-white/[0.06] border-b border-white/[0.06] pb-3.5 sm:grid-cols-6 sm:divide-x sm:divide-y-0"
                data-testid="live-telemetry-kpi-strip"
              >
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-400">Speed / Gear</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-cyan-300 tabular-nums">
                    {Math.round(liveFrame.speedKmh)} <span className="text-xs font-normal text-slate-400">km/h</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                    G{liveFrame.gear === 0 ? 'N' : liveFrame.gear} · {Math.round(liveFrame.rpm)} RPM
                  </div>
                </div>

                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-400">
                    Live Δt vs {compareTarget === 'pro' ? 'Pro' : 'Target'}
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                      liveFrame.deltaSec <= 0 ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {formatDelta(liveFrame.deltaSec)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                    Lap {liveFrame.lapNumber} · {(liveFrame.lapDistPct * 100).toFixed(0)}%
                  </div>
                </div>

                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-400">Pedals / Steer</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-slate-100 tabular-nums">
                    <span className="text-emerald-400">{Math.round(liveFrame.throttle * 100)}%</span>
                    <span className="mx-1 text-slate-400">/</span>
                    <span className="text-rose-400">{Math.round(liveFrame.brake * 100)}%</span>
                  </div>
                  <div className="font-mono text-[11px] text-violet-300 tabular-nums">
                    Steer {(liveFrame.steeringRad * 57.2958).toFixed(0)}°
                  </div>
                </div>

                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-400">Wheel Slip (F / R)</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-slate-100 tabular-nums">
                    <span className={liveFrame.frontWheelSlip > 0.35 ? 'text-amber-400' : 'text-slate-100'}>
                      {Math.round(liveFrame.frontWheelSlip * 100)}%
                    </span>
                    <span className="mx-1 text-slate-400">/</span>
                    <span className={liveFrame.rearWheelSlip > 0.35 ? 'text-rose-400' : 'text-slate-100'}>
                      {Math.round(liveFrame.rearWheelSlip * 100)}%
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    <span className={liveFrame.absActive ? 'font-semibold text-amber-400' : ''}>
                      ABS {liveFrame.absActive ? 'ON' : 'OFF'}
                    </span>
                    {' · '}
                    <span className={liveFrame.tcActive ? 'font-semibold text-cyan-300' : ''}>
                      TC {liveFrame.tcActive ? 'ON' : 'OFF'}
                    </span>
                  </div>
                </div>

                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-400">G-Force (Lat / Lon)</div>
                  <div className="mt-0.5 whitespace-nowrap font-mono text-sm font-bold text-slate-100 tabular-nums sm:text-base">
                    {liveFrame.latG.toFixed(2)} <span className="text-slate-400">/</span> {liveFrame.longG.toFixed(2)}G
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                    Peak {liveSeries.peakLatG.toFixed(2)}G lat
                  </div>
                </div>

                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-400">Window Overlap</div>
                  <div
                    className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                      liveSeries.pedalOverlapPct > 4 ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {liveSeries.pedalOverlapPct.toFixed(1)}%
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                    Avg {liveSeries.avgSpeedKmh} · Pk {liveSeries.peakSpeedKmh} km/h
                  </div>
                </div>
              </div>
            )}

            {/* 3-Channel Rolling Oscilloscope */}
            <div
              className="rounded-lg bg-[#0A0E16] p-3.5"
              data-testid="live-telemetry-scopes"
            >
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-[11px] font-medium text-slate-300 tabular-nums">
                    Window ({liveSeries.points.length}/120)
                  </span>
                  <span className="text-[11px] text-cyan-400">― Speed</span>
                  <span className="text-[11px] text-slate-400">-- Ref</span>
                  <span className="text-[11px] text-sky-300">― Δt</span>
                  <span className="text-[11px] text-emerald-400">― Thr</span>
                  <span className="text-[11px] text-rose-400">― Brk</span>
                  {showAdvancedChannels && (
                    <span className="text-[11px] text-amber-400">.. Slip</span>
                  )}
                  <button
                    type="button"
                    data-testid="toggle-advanced-channels-btn"
                    aria-pressed={showAdvancedChannels}
                    onClick={() => setShowAdvancedChannels((v) => !v)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] cursor-pointer whitespace-nowrap transition-colors ${
                      showAdvancedChannels
                        ? 'border-cyan-400/40 bg-cyan-500/12 text-cyan-200'
                        : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:text-white'
                    }`}
                  >
                    {showAdvancedChannels ? 'Hide Advanced' : 'Advanced Channels'}
                  </button>
                </div>

                <div className="min-h-[20px] font-mono text-xs tabular-nums">
                  {liveHoverPoint ? (
                    <span className="text-slate-200">
                      Sample {liveHoverPoint.index + 1}/{liveSeries.points.length} ·{' '}
                      {Math.round(liveHoverPoint.lapDistPct * track.lengthKm * 1000)}m ·{' '}
                      {liveHoverPoint.speedKmh.toFixed(0)} vs {liveHoverPoint.refSpeedKmh.toFixed(0)} km/h ·{' '}
                      <span className={liveHoverPoint.deltaSec <= 0 ? 'text-emerald-400' : 'text-amber-300'}>
                        Δt {formatDelta(liveHoverPoint.deltaSec)}
                      </span>{' '}
                      · Thr {Math.round(liveHoverPoint.throttle * 100)}% · Brk{' '}
                      {Math.round(liveHoverPoint.brake * 100)}% · Str {liveHoverPoint.steeringDeg.toFixed(0)}°
                    </span>
                  ) : (
                    <span className="font-sans text-slate-400">
                      {isLiveActive
                        ? 'Real-time rolling buffer active · move cursor across traces to freeze-inspect any sample'
                        : 'Buffer ready · start sim session or Practice Demo to stream rolling channels'}
                    </span>
                  )}
                </div>
              </div>

              <div
                className="relative cursor-crosshair select-none"
                onMouseMove={(e) => {
                  if (liveSeries.points.length === 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  setLiveHoverIdx(Math.round(ratio * (liveSeries.points.length - 1)));
                }}
                onMouseLeave={() => setLiveHoverIdx(null)}
              >
                {/* Live Speed vs Ref */}
                <svg
                  viewBox={`0 0 ${width} ${speedHeight}`}
                  preserveAspectRatio="none"
                  className="h-24 w-full"
                  aria-label="Live rolling speed telemetry trace"
                >
                  <line x1="0" y1={speedHeight * 0.25} x2={width} y2={speedHeight * 0.25} stroke="#1E293B" strokeDasharray="3 3" />
                  <line x1="0" y1={speedHeight * 0.5} x2={width} y2={speedHeight * 0.5} stroke="#1E293B" strokeDasharray="3 3" />
                  <line x1="0" y1={speedHeight * 0.75} x2={width} y2={speedHeight * 0.75} stroke="#1E293B" strokeDasharray="3 3" />
                  {liveRefSpeedPath && (
                    <path d={liveRefSpeedPath} fill="none" stroke="#64748B" strokeWidth="1.75" strokeDasharray="5 4" />
                  )}
                  {liveSpeedPath && (
                    <path d={liveSpeedPath} fill="none" stroke="#06B6D4" strokeWidth="2.25" />
                  )}
                  {liveHoverPoint && (
                    <line
                      x1={liveHoverPoint.xNorm * width}
                      y1={0}
                      x2={liveHoverPoint.xNorm * width}
                      y2={speedHeight}
                      stroke="#F59E0B"
                      strokeWidth="1"
                    />
                  )}
                </svg>

                {/* Live Delta-T */}
                <svg
                  viewBox={`0 0 ${width} ${deltaHeight}`}
                  preserveAspectRatio="none"
                  className="mt-1 h-16 w-full border-t border-white/[0.07]"
                  aria-label="Live rolling delta-t telemetry trace"
                >
                  <line
                    x1="0"
                    y1={deltaHeight / 2}
                    x2={width}
                    y2={deltaHeight / 2}
                    stroke="#334155"
                    strokeDasharray="4 4"
                  />
                  <text x="6" y="14" fill="#64748B" fontSize="10" fontFamily="monospace">
                    {`-${liveSeries.maxAbsDeltaSec.toFixed(1)}s (Faster)`}
                  </text>
                  <text x="6" y={deltaHeight - 6} fill="#64748B" fontSize="10" fontFamily="monospace">
                    {`+${liveSeries.maxAbsDeltaSec.toFixed(1)}s (Slower)`}
                  </text>
                  {liveDeltaPath && (
                    <path d={liveDeltaPath} fill="none" stroke="#38BDF8" strokeWidth="2" />
                  )}
                  {liveHoverPoint && (
                    <line
                      x1={liveHoverPoint.xNorm * width}
                      y1={0}
                      x2={liveHoverPoint.xNorm * width}
                      y2={deltaHeight}
                      stroke="#F59E0B"
                      strokeWidth="1"
                    />
                  )}
                </svg>

                {/* Live Pedals + Front Wheel Slip + Optional Steer */}
                <svg
                  viewBox={`0 0 ${width} ${pedalHeight}`}
                  preserveAspectRatio="none"
                  className="mt-1 h-20 w-full border-t border-white/[0.07]"
                  aria-label="Live rolling pedals, wheel slip and steering telemetry trace"
                >
                  {showSteeringTrace && (
                    <>
                      <line
                        x1="0"
                        y1={pedalHeight / 2}
                        x2={width}
                        y2={pedalHeight / 2}
                        stroke="#1E293B"
                        strokeDasharray="2 4"
                      />
                      {liveSteerPath && (
                        <path d={liveSteerPath} fill="none" stroke="#A78BFA" strokeWidth="1.4" strokeOpacity="0.85" />
                      )}
                    </>
                  )}
                  {showAdvancedChannels && liveFrontSlipPath && (
                    <path d={liveFrontSlipPath} fill="none" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="3 3" />
                  )}
                  {liveThrottlePath && (
                    <path d={liveThrottlePath} fill="none" stroke="#10B981" strokeWidth="2" />
                  )}
                  {liveBrakePath && (
                    <path d={liveBrakePath} fill="none" stroke="#EF4444" strokeWidth="2" />
                  )}
                  {liveHoverPoint && (
                    <line
                      x1={liveHoverPoint.xNorm * width}
                      y1={0}
                      x2={liveHoverPoint.xNorm * width}
                      y2={pedalHeight}
                      stroke="#F59E0B"
                      strokeWidth="1"
                    />
                  )}
                </svg>
              </div>
            </div>

            {/* 3-Card Live Sync Grid: Track Position, G-Force Friction Circle, 4-Corner Tires & Brakes */}
            {liveFrame && (
              <div
                className="grid grid-cols-1 gap-4 lg:grid-cols-12"
                data-testid="live-telemetry-bottom-grid"
              >
                {/* Live Circuit Sync Minimap */}
                <div className={`rounded-lg bg-[#0A0E16] p-4 ${showAdvancedChannels ? 'lg:col-span-4' : 'lg:col-span-6'}`}>
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                    <span className="font-medium text-slate-300">Live Circuit Sync</span>
                    <span className="font-mono text-[11px] tabular-nums text-cyan-300">
                      {Math.round(currentLivePct * track.lengthKm * 1000)}m /{' '}
                      {Math.round(track.lengthKm * 1000)}m
                    </span>
                  </div>
                  <svg
                    viewBox={track.svgViewBox}
                    preserveAspectRatio="xMidYMid meet"
                    className="h-28 w-full"
                    aria-label={`${track.name} live car position`}
                  >
                    <path
                      d={track.svgPath}
                      fill="none"
                      stroke="#1E293B"
                      strokeWidth={14}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={track.svgPath}
                      fill="none"
                      stroke="#475569"
                      strokeWidth={4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {liveContextCornerPose && (
                      <circle
                        cx={liveContextCornerPose.x}
                        cy={liveContextCornerPose.y}
                        r={10}
                        fill="#F59E0B"
                        fillOpacity={0.25}
                        stroke="#F59E0B"
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      cx={currentLivePose.x}
                      cy={currentLivePose.y}
                      r={13}
                      fill="#10B981"
                      fillOpacity={0.28}
                    />
                    <circle
                      cx={currentLivePose.x}
                      cy={currentLivePose.y}
                      r={6.5}
                      fill="#34D399"
                      stroke="#ECFDF5"
                      strokeWidth={2}
                    />
                  </svg>
                  {liveContextCorner && (
                    <div className="mt-2 border-t border-white/[0.07] pt-2 text-xs">
                      <div className="font-medium text-amber-300">
                        {liveContextCorner.isInside ? 'Active Corner' : 'Next Corner'}: T
                        {liveContextCorner.corner.number} · {liveContextCorner.corner.name}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                        {liveContextCorner.corner.coachingCue}
                      </p>
                    </div>
                  )}
                </div>

                {/* G-Force Friction Circle & Slip Monitor (shown in Advanced Channels) */}
                {showAdvancedChannels && (
                <div
                  className="rounded-lg bg-[#0A0E16] p-4 lg:col-span-4"
                  data-testid="live-gforce-circle"
                >
                  <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-slate-400">
                    <span className="font-medium text-slate-300">G-Force Circle</span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-400 whitespace-nowrap">
                      {liveSeries.peakLatG.toFixed(2)}G lat · {liveSeries.peakBrakeG.toFixed(2)}G brk
                    </span>
                  </div>
                  <div className="grid grid-cols-12 items-center gap-3">
                    <div className="col-span-5 flex justify-center">
                      <svg
                        viewBox="0 0 120 120"
                        className="h-28 w-28"
                        aria-label="Live G-force friction circle"
                      >
                        <circle cx="60" cy="60" r="48" fill="#0D111A" stroke="#1E293B" strokeWidth="1" />
                        <circle cx="60" cy="60" r="32" fill="none" stroke="#1E293B" strokeDasharray="3 3" strokeWidth="1" />
                        <circle cx="60" cy="60" r="16" fill="none" stroke="#1E293B" strokeDasharray="2 3" strokeWidth="1" />
                        <line x1="12" y1="60" x2="108" y2="60" stroke="#1E293B" strokeWidth="1" />
                        <line x1="60" y1="12" x2="60" y2="108" stroke="#1E293B" strokeWidth="1" />
                        {(() => {
                          const maxG = 3.2;
                          const gx = Math.max(-44, Math.min(44, (liveFrame.latG / maxG) * 44));
                          const gy = Math.max(-44, Math.min(44, (-liveFrame.longG / maxG) * 44));
                          return (
                            <>
                              <line
                                x1="60"
                                y1="60"
                                x2={60 + gx}
                                y2={60 + gy}
                                stroke="#06B6D4"
                                strokeWidth="1.5"
                                strokeOpacity="0.6"
                              />
                              <circle cx={60 + gx} cy={60 + gy} r="9" fill="#06B6D4" fillOpacity="0.22" />
                              <circle
                                cx={60 + gx}
                                cy={60 + gy}
                                r="4.5"
                                fill="#22D3EE"
                                stroke="#ECFEFF"
                                strokeWidth="1.5"
                              />
                            </>
                          );
                        })()}
                        <text x="63" y="20" fill="#64748B" fontSize="8" fontFamily="monospace">
                          ACC
                        </text>
                        <text x="63" y="104" fill="#64748B" fontSize="8" fontFamily="monospace">
                          BRK
                        </text>
                      </svg>
                    </div>
                    <div className="col-span-7 space-y-2.5 text-xs">
                      <div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">Front Wheel Slip</span>
                          <span className={`font-mono tabular-nums ${liveFrame.frontWheelSlip > 0.35 ? 'text-amber-400' : 'text-slate-200'}`}>
                            {Math.round(liveFrame.frontWheelSlip * 100)}%
                          </span>
                        </div>
                        <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1 h-1.5 w-full rounded bg-white/[0.08]" aria-hidden="true">
                          <rect x="0" y="0" width={Math.min(100, Math.round(liveFrame.frontWheelSlip * 100))} height="6" rx="2" fill="#FBBF24" />
                        </svg>
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">Rear Wheel Slip</span>
                          <span className={`font-mono tabular-nums ${liveFrame.rearWheelSlip > 0.35 ? 'text-rose-400' : 'text-slate-200'}`}>
                            {Math.round(liveFrame.rearWheelSlip * 100)}%
                          </span>
                        </div>
                        <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1 h-1.5 w-full rounded bg-white/[0.08]" aria-hidden="true">
                          <rect x="0" y="0" width={Math.min(100, Math.round(liveFrame.rearWheelSlip * 100))} height="6" rx="2" fill="#FB7185" />
                        </svg>
                      </div>
                      <div className="flex items-center justify-between border-t border-white/[0.07] pt-2 text-[11px] text-slate-400">
                        <span>Off-Track Risk</span>
                        <span className={`font-mono tabular-nums ${liveFrame.offTrackRisk > 0.4 ? 'text-rose-400' : 'text-emerald-400'}`}>
                          {Math.round(liveFrame.offTrackRisk * 100)}%
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
                )}

                {/* 4-Corner Live Tires, Brakes & Energy */}
                <div
                  className={`rounded-lg bg-[#0A0E16] p-4 ${showAdvancedChannels ? 'lg:col-span-4' : 'lg:col-span-6'}`}
                  data-testid="live-four-corner-grid"
                >
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                    <span className="font-medium text-slate-300">4-Corner Tires &amp; Brakes</span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-300">
                      Opt {car.optimalTireTempRange[0]}–{car.optimalTireTempRange[1]}°C
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-white/[0.06] pt-2.5 font-mono text-xs tabular-nums">
                    {(
                      [
                        { key: 'fl', label: 'FL' },
                        { key: 'fr', label: 'FR' },
                        { key: 'rl', label: 'RL' },
                        { key: 'rr', label: 'RR' },
                      ] as const
                    ).map(({ key, label }) => {
                      const tTemp = Math.round(liveFrame.tireTempC[key]);
                      const tPsi = liveFrame.tirePressurePsi[key];
                      const tWear = Math.round(liveFrame.tireWearPct[key]);
                      const bTemp = Math.round(liveFrame.brakeTempC[key]);
                      return (
                        <div key={key} className="min-w-0">
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="font-sans text-[11px] font-semibold text-slate-400">{label}</span>
                            <span className={`text-sm font-bold ${renderTireTempTone(tTemp)}`}>
                              {tTemp}°C
                            </span>
                          </div>
                          <div className="mt-0.5 whitespace-nowrap text-[10px] text-slate-400">
                            {tPsi.toFixed(1)} psi · {tWear}%
                          </div>
                          {showAdvancedChannels && (
                            <div className="mt-0.5 text-[10px] text-slate-500">
                              Brk <span className={bTemp > 780 ? 'text-rose-400' : 'text-slate-300'}>{bTemp}°C</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2 font-mono text-[11px] text-slate-400 tabular-nums">
                    <span>
                      Fuel <span className="font-semibold text-slate-200">{liveFrame.fuelLiters.toFixed(1)}L</span>
                      {typeof liveFrame.virtualEnergyPct === 'number' && (
                        <>
                          {' '}· VE <span className="font-semibold text-cyan-300">{liveFrame.virtualEnergyPct.toFixed(0)}%</span>
                        </>
                      )}
                    </span>
                    <span>
                      Track {Math.round(liveFrame.trackTempC ?? 30)}°C · Flag{' '}
                      <span className="uppercase text-slate-200">{liveFrame.flagState}</span>
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <>

        {/* Clean Hairline-Divided Skill KPI Strip */}
        <div className="mt-4 grid grid-cols-2 divide-y divide-white/[0.06] border-b border-white/[0.06] pb-3.5 sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Lap Time</div>
            <div className="mt-0.5 font-mono text-base font-bold text-slate-100 tabular-nums">
              {formatLapTime(activeLap.lapTimeSec)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">
              Gap to {compareTarget === 'pro' ? 'Pro' : 'Target'}
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-amber-400 tabular-nums">
              {formatDelta(activeLap.lapTimeSec - compareLapTimeSec)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Trail-Brake</div>
            <div className="mt-0.5 font-mono text-base font-bold text-cyan-400 tabular-nums">
              {skillMetrics.trailBrakingScore}/100
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Pedal Overlap</div>
            <div
              className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                skillMetrics.pedalOverlapPct > 4 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {skillMetrics.pedalOverlapPct.toFixed(1)}%
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Smoothness</div>
            <div className="mt-0.5 font-mono text-base font-bold text-slate-100 tabular-nums">
              {skillMetrics.inputSmoothnessScore}/100
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Potential Gain</div>
            <div className="mt-0.5 font-mono text-base font-bold text-emerald-400 tabular-nums">
              -{skillMetrics.potentialGainSec.toFixed(2)}s
            </div>
          </div>
        </div>

        {/* Compact Priority Corner Drills + 1-line plain-English takeaway */}
        {skillMetrics.topLossDrills.length > 0 && (() => {
          const activeDrill =
            skillMetrics.topLossDrills.find((d) => d.cornerId === selectedCorner?.id) ??
            skillMetrics.topLossDrills[0];
          return (
            <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-400 shrink-0">
                  <Target className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                  <span>Focus</span>
                </span>
                {skillMetrics.topLossDrills.map((drill, idx) => {
                  const isSelected = drill.cornerId === selectedCorner?.id;
                  return (
                    <button
                      key={drill.cornerId}
                      type="button"
                      title={drill.actionDrill}
                      onClick={() => {
                        setSelectedCornerId(drill.cornerId);
                        setTraceScope('corner');
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-cyan-500/15 text-cyan-200 font-medium'
                          : 'bg-white/[0.03] text-slate-300 hover:bg-white/[0.07] hover:text-white'
                      }`}
                    >
                      <span className="text-slate-500">#{idx + 1}</span>
                      <span>T{drill.cornerNumber} {drill.cornerName}</span>
                      <span className="font-mono text-[11px] font-semibold text-amber-400 tabular-nums">
                        +{drill.timeLostSec.toFixed(2)}s
                      </span>
                    </button>
                  );
                })}
              </div>
              {activeDrill && (
                <p
                  data-testid="telemetry-plain-coach-tip"
                  className="text-[13px] leading-snug text-slate-200"
                >
                  <span className="font-semibold text-cyan-300">
                    T{activeDrill.cornerNumber} Coach Tip:
                  </span>{' '}
                  {activeDrill.actionDrill}
                </p>
              )}
            </div>
          );
        })()}

        {/* Corner Selector (Wraps cleanly with zero horizontal clipping) */}
        <div className="mt-4 flex items-center gap-2">
          <span className="text-[11px] font-medium text-slate-400 shrink-0">
            Corners
          </span>
          <div
            className="flex flex-1 flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Circuit corners"
          >
            {track.corners.map((corner) => {
              const active = corner.id === selectedCorner?.id;
              return (
                <button
                  key={corner.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCornerId(corner.id)}
                  className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-200'
                      : 'bg-white/[0.03] text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
                  }`}
                >
                  T{corner.number} · {corner.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Synchronized 3-Channel MoTeC/VRS SVG Telemetry Trace (Speed + Delta-T + Pedals & Steer) */}
        <div className="mt-4 rounded-lg bg-[#0A0E16] p-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <div
                className="inline-flex rounded-lg bg-white/[0.04] p-0.5 text-[11px] shrink-0"
                data-testid="trace-zoom-toggle"
              >
                <button
                  type="button"
                  onClick={() => setTraceScope('lap')}
                  data-testid="trace-full-lap-btn"
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium cursor-pointer whitespace-nowrap transition-colors ${
                    traceScope === 'lap'
                      ? 'bg-white/[0.1] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Maximize2 className="h-3 w-3" aria-hidden="true" />
                  <span>Full Lap</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTraceScope('corner')}
                  data-testid="trace-corner-zoom-btn"
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium cursor-pointer whitespace-nowrap transition-colors ${
                    traceScope === 'corner'
                      ? 'bg-cyan-400/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ZoomIn className="h-3 w-3" aria-hidden="true" />
                  <span>{selectedCorner ? `Corner Zoom · T${selectedCorner.number}` : 'Corner Zoom'}</span>
                </button>
              </div>
              <span className="text-xs text-cyan-400">― Speed</span>
              <span className="text-xs text-slate-400">-- Ref</span>
              <span className="text-xs text-sky-300">― Δt (s)</span>
              <span className="text-xs text-emerald-400">― Throttle</span>
              <span className="text-xs text-rose-400">― Brake</span>
              {showAdvancedChannels && (
                <span className="text-xs text-amber-400">-- Ref Brake</span>
              )}
              <button
                type="button"
                data-testid="toggle-advanced-channels-btn"
                aria-pressed={showAdvancedChannels}
                onClick={() => setShowAdvancedChannels((v) => !v)}
                className={`rounded-md border px-2 py-0.5 text-[11px] cursor-pointer whitespace-nowrap transition-colors ${
                  showAdvancedChannels
                    ? 'border-cyan-400/40 bg-cyan-500/12 text-cyan-200'
                    : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:text-white'
                }`}
              >
                {showAdvancedChannels ? 'Hide Advanced' : 'Advanced Channels'}
              </button>
            </div>
            <div
              className="min-h-[20px] font-mono text-xs tabular-nums"
              data-testid="telemetry-cursor-readout"
            >
              {hoverUserFrame && hoverRefSample ? (
                <span className="text-slate-200">
                  {Math.round(hoverUserFrame.lapDistPct * track.lengthKm * 1000)}m ·{' '}
                  {hoverUserFrame.speedKmh.toFixed(0)} vs {hoverRefSample.speedKmh.toFixed(0)} km/h ·{' '}
                  {hoverDeltaSec !== null && (
                    <span className={hoverDeltaSec <= 0 ? 'text-emerald-400' : 'text-amber-300'}>
                      Δt {formatDelta(hoverDeltaSec)}{' '}
                    </span>
                  )}
                  · Brk {Math.round(hoverUserFrame.brake * 100)}% vs{' '}
                  {Math.round(hoverRefSample.brake * 100)}% · Thr{' '}
                  {Math.round(hoverUserFrame.throttle * 100)}% · Str{' '}
                  {(hoverUserFrame.steeringRad * 57.3).toFixed(0)}°
                </span>
              ) : (
                <span className="font-sans text-slate-400">
                  {traceScope === 'corner' && selectedCorner
                    ? `Zoomed on T${selectedCorner.number} ${selectedCorner.name} (${Math.round(domain.minPct * track.lengthKm * 1000)}m–${Math.round(domain.maxPct * track.lengthKm * 1000)}m) · move cursor to inspect`
                    : 'Move cursor across channels to inspect speed, Δt, braking & steering'}
                </span>
              )}
            </div>
          </div>

          <div
            className="relative cursor-crosshair select-none"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
              setHoverPct(svgRatioToPct(ratio, domain));
            }}
            onMouseLeave={() => setHoverPct(null)}
          >
            {/* Band 1: Speed */}
            <svg
              viewBox={`0 0 ${width} ${speedHeight}`}
              preserveAspectRatio="none"
              className="h-32 w-full"
              aria-label="Speed trace comparison"
            >
              <defs>
                <clipPath id={`${clipPrefix}-spd`}>
                  <rect x={0} y={0} width={width} height={speedHeight} />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipPrefix}-spd)`}>
                {selectedCorner && (
                  <rect
                    x={projectPctToSvgX(selectedCorner.startPct, domain, width)}
                    y={0}
                    width={Math.max(
                      12,
                      projectPctToSvgX(selectedCorner.exitPct, domain, width) -
                        projectPctToSvgX(selectedCorner.startPct, domain, width)
                    )}
                    height={speedHeight}
                    fill="#06B6D4"
                    fillOpacity="0.09"
                  />
                )}
                <line x1="0" y1={speedHeight * 0.25} x2={width} y2={speedHeight * 0.25} stroke="#1E293B" strokeDasharray="3 3" />
                <line x1="0" y1={speedHeight * 0.5} x2={width} y2={speedHeight * 0.5} stroke="#1E293B" strokeDasharray="3 3" />
                <line x1="0" y1={speedHeight * 0.75} x2={width} y2={speedHeight * 0.75} stroke="#1E293B" strokeDasharray="3 3" />
                <path d={refSpeedPath} fill="none" stroke="#64748B" strokeWidth="1.75" strokeDasharray="5 4" />
                <path d={userSpeedPath} fill="none" stroke="#06B6D4" strokeWidth="2.25" />
                {hoverSvgX !== null && (
                  <line x1={hoverSvgX} y1={0} x2={hoverSvgX} y2={speedHeight} stroke="#F59E0B" strokeWidth="1" />
                )}
              </g>
            </svg>

            {/* Band 2: MoTeC Delta-T (Time Gain/Loss vs Reference) */}
            <svg
              viewBox={`0 0 ${width} ${deltaHeight}`}
              preserveAspectRatio="none"
              className="mt-1.5 h-20 w-full border-t border-white/[0.07]"
              aria-label="Delta time trace vs pro reference"
              data-testid="delta-t-chart"
            >
              <defs>
                <clipPath id={`${clipPrefix}-dlt`}>
                  <rect x={0} y={0} width={width} height={deltaHeight} />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipPrefix}-dlt)`}>
                {selectedCorner && (
                  <rect
                    x={projectPctToSvgX(selectedCorner.startPct, domain, width)}
                    y={0}
                    width={Math.max(
                      12,
                      projectPctToSvgX(selectedCorner.exitPct, domain, width) -
                        projectPctToSvgX(selectedCorner.startPct, domain, width)
                    )}
                    height={deltaHeight}
                    fill="#06B6D4"
                    fillOpacity="0.09"
                  />
                )}
                <line
                  x1="0"
                  y1={deltaHeight / 2}
                  x2={width}
                  y2={deltaHeight / 2}
                  stroke="#334155"
                  strokeDasharray="4 4"
                />
                <text x="6" y="14" fill="#64748B" fontSize="10" fontFamily="monospace">
                  {`-${deltaSeries.maxAbsDeltaSec.toFixed(1)}s (Faster)`}
                </text>
                <text x="6" y={deltaHeight - 6} fill="#64748B" fontSize="10" fontFamily="monospace">
                  {`+${deltaSeries.maxAbsDeltaSec.toFixed(1)}s (Slower)`}
                </text>
                <path d={deltaTPath} fill="none" stroke="#38BDF8" strokeWidth="2" />
                {hoverSvgX !== null && (
                  <line x1={hoverSvgX} y1={0} x2={hoverSvgX} y2={deltaHeight} stroke="#F59E0B" strokeWidth="1" />
                )}
              </g>
            </svg>

            {/* Band 3: Throttle, Brake & Optional Steering Overlay */}
            <svg
              viewBox={`0 0 ${width} ${pedalHeight}`}
              preserveAspectRatio="none"
              className="mt-1.5 h-28 w-full border-t border-white/[0.07]"
              aria-label="Throttle, brake and steering trace"
            >
              <defs>
                <clipPath id={`${clipPrefix}-pdl`}>
                  <rect x={0} y={0} width={width} height={pedalHeight} />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipPrefix}-pdl)`}>
                {selectedCorner && (
                  <rect
                    x={projectPctToSvgX(selectedCorner.startPct, domain, width)}
                    y={0}
                    width={Math.max(
                      12,
                      projectPctToSvgX(selectedCorner.exitPct, domain, width) -
                        projectPctToSvgX(selectedCorner.startPct, domain, width)
                    )}
                    height={pedalHeight}
                    fill="#06B6D4"
                    fillOpacity="0.09"
                  />
                )}
                {showSteeringTrace && (
                  <>
                    <line
                      x1="0"
                      y1={pedalHeight / 2}
                      x2={width}
                      y2={pedalHeight / 2}
                      stroke="#1E293B"
                      strokeDasharray="2 4"
                    />
                    <path
                      d={userSteerPath}
                      fill="none"
                      stroke="#A78BFA"
                      strokeWidth="1.4"
                      strokeOpacity="0.85"
                    />
                  </>
                )}
                <path
                  d={refThrottlePath}
                  fill="none"
                  stroke="#34D399"
                  strokeOpacity="0.32"
                  strokeWidth="1.35"
                  strokeDasharray="4 4"
                />
                {showAdvancedChannels && (
                  <path d={refBrakePath} fill="none" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="4 4" />
                )}
                <path d={userThrottlePath} fill="none" stroke="#10B981" strokeWidth="2" />
                <path d={userBrakePath} fill="none" stroke="#EF4444" strokeWidth="2" />
                {hoverSvgX !== null && (
                  <line x1={hoverSvgX} y1={0} x2={hoverSvgX} y2={pedalHeight} stroke="#F59E0B" strokeWidth="1" />
                )}
              </g>
            </svg>
          </div>
        </div>

        {/* Selected Corner Deep Inspection + MoTeC Synced Circuit Map */}
        {selectedCorner && selectedComparison && (
          <div className="mt-4 grid grid-cols-1 gap-4 rounded-lg border border-white/[0.07] bg-white/[0.02] p-4 md:grid-cols-12 md:items-center">
            <div
              className="rounded-lg border border-white/[0.07] bg-[#0B0F18] p-2.5 md:col-span-3"
              data-testid="telemetry-circuit-minimap"
            >
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-medium text-slate-300">Circuit Sync</span>
                <span className="font-mono text-[10px] tabular-nums text-cyan-300">
                  {Math.round(activeCursorPct * track.lengthKm * 1000)}m ·{' '}
                  {hoverPct !== null ? 'Trace' : `T${selectedCorner.number}`}
                </span>
              </div>
              <svg
                viewBox={track.svgViewBox}
                preserveAspectRatio="xMidYMid meet"
                className="h-24 w-full"
                aria-label={`${track.name} telemetry trace position map`}
              >
                <path
                  d={track.svgPath}
                  fill="none"
                  stroke="#1E293B"
                  strokeWidth={14}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={track.svgPath}
                  fill="none"
                  stroke="#475569"
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {miniSectorSegments.map((seg) => {
                  const stroke =
                    seg.status === 'faster'
                      ? '#34D399'
                      : seg.status === 'big_loss'
                        ? '#F43F5E'
                        : seg.status === 'slower'
                          ? '#F59E0B'
                          : '#475569';
                  return (
                    <path
                      key={seg.index}
                      d={seg.pathD}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={5.5}
                      strokeOpacity={seg.status === 'neutral' ? 0.35 : 0.9}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}
                {selectedCornerPose && (
                  <circle
                    cx={selectedCornerPose.x}
                    cy={selectedCornerPose.y}
                    r={10}
                    fill="#F59E0B"
                    fillOpacity={0.28}
                    stroke="#F59E0B"
                    strokeWidth={2}
                  />
                )}
                <circle
                  cx={activeCursorPose.x}
                  cy={activeCursorPose.y}
                  r={12}
                  fill="#06B6D4"
                  fillOpacity={0.25}
                />
                <circle
                  cx={activeCursorPose.x}
                  cy={activeCursorPose.y}
                  r={6.5}
                  fill="#22D3EE"
                  stroke="#ECFEFF"
                  strokeWidth={2}
                />
              </svg>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400" data-testid="mini-sector-legend">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-2.5 rounded-full bg-emerald-400" />
                  <span>Fast</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-2.5 rounded-full bg-amber-400" />
                  <span>Slow</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-2.5 rounded-full bg-rose-500" />
                  <span>Loss</span>
                </span>
              </div>
            </div>

            <div className="md:col-span-4">
              <div className="text-[11px] font-medium text-cyan-400">
                {`Selected Corner · Sector ${selectedCorner.sector}`}
              </div>
              <h3 className="mt-0.5 font-display text-lg font-semibold text-slate-100">
                Turn {selectedCorner.number}: {selectedCorner.name}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {selectedComparison.primaryIssue}
              </p>
              <p className="mt-1.5 text-xs text-slate-400">
                Pro Cue: {selectedCorner.coachingCue}
              </p>
            </div>
            <div className="grid grid-cols-2 divide-y divide-white/[0.07] border-t border-white/[0.07] pt-3 sm:grid-cols-2 sm:divide-x sm:divide-y md:col-span-5 md:border-t-0 md:border-l md:pl-4 md:pt-0">
              <div className="py-2 pr-3">
                <div className="text-[11px] font-medium text-slate-400">Brake Point</div>
                <div
                  className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                    selectedComparison.brakingDeltaMeters > 5 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {formatBrakeDeltaMeters(selectedComparison.brakingDeltaMeters)}
                </div>
                <div className="text-[11px] text-slate-400">
                  {formatBrakeDeltaNote(selectedComparison.brakingDeltaMeters)}
                </div>
              </div>
              <div className="py-2 pl-3 sm:border-t-0">
                <div className="text-[11px] font-medium text-slate-400">Apex Speed</div>
                <div
                  className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                    selectedComparison.minApexSpeedDeltaKmh < -3 ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  {selectedComparison.minApexSpeedDeltaKmh >= 0
                    ? `+${selectedComparison.minApexSpeedDeltaKmh}`
                    : selectedComparison.minApexSpeedDeltaKmh}{' '}
                  km/h
                </div>
                <div className="text-[11px] text-slate-500">Target {selectedCorner.targetApexSpeedKmh} km/h</div>
              </div>
              <div className="py-2 pr-3 sm:border-l-0">
                <div className="text-[11px] font-medium text-slate-400">Trail Score</div>
                <div className="mt-1 font-mono text-base font-semibold text-cyan-400 tabular-nums">
                  {selectedComparison.trailBrakingScore}/100
                </div>
                <div className="text-[11px] text-slate-500">Brake-to-steer</div>
              </div>
              <div className="py-2 pl-3">
                <div className="text-[11px] font-medium text-slate-400">Time Lost</div>
                <div
                  className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                    selectedComparison.timeLostSec > 0.08 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {formatDelta(selectedComparison.timeLostSec)}
                </div>
                <div className="text-[11px] text-slate-500">Target gear {selectedCorner.targetGear}</div>
              </div>
            </div>

            {selectedBrakingScore && (
              <div
                className="border-t border-white/[0.07] pt-3 md:col-span-12"
                data-testid="braking-phase-scorecard"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-200">Braking-Phase Scorecard</span>
                  <span className="text-[11px] text-slate-400">
                    {selectedBrakingScore.headline}{' '}
                    <span className="font-mono font-semibold text-cyan-300">
                      ({selectedBrakingScore.overallPct}/100)
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    { label: 'Initial Hit', score: selectedBrakingScore.initialHitPct },
                    { label: 'Trail Decay', score: selectedBrakingScore.trailDecayPct },
                    { label: 'Release Smooth', score: selectedBrakingScore.releaseSmoothPct },
                  ].map((item) => {
                    const barColor =
                      item.score >= 82
                        ? 'bg-emerald-400'
                        : item.score >= 65
                          ? 'bg-amber-400'
                          : 'bg-rose-400';
                    return (
                      <div key={item.label}>
                        <div className="mb-1 flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">{item.label}</span>
                          <span className="font-mono font-semibold tabular-nums text-slate-200">
                            {item.score}%
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className={`h-full rounded-full ${barColor} transition-all duration-150`}
                            style={{ width: `${item.score}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
        <div className="mt-4 border-t border-white/[0.07] pt-4">
          <details className="group" data-testid="pro-math-channels-details">
            <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold text-slate-300 hover:text-white">
              <span>Pro Math Channels (Understeer / Oversteer · Steering Histogram · Fuel Pace)</span>
              <span className="font-mono text-[11px] text-cyan-300 group-open:hidden">Show</span>
              <span className="font-mono text-[11px] text-slate-400 hidden group-open:inline">Hide</span>
            </summary>
            <div className="mt-3">
              <ProTelemetryInsights
                frames={activeLap.frames}
                recordedLaps={sessionLaps}
                fuelBurnPerLapL={car.carClass === 'Hypercar' ? 3.8 : 2.9}
                carClass={car.carClass}
              />
            </div>
          </details>
        </div>
          </>
        )}
      </section>

      {/* AI Engineer Debrief Output */}
      {(aiAnalysis || analyzeError) && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#111622] p-5" data-testid="ai-lap-debrief">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                {aiAnalysis?.headline || 'AI Engineer Telemetry Debrief'}
              </h2>
            </div>
            {aiAnalysis?.spokenSummary && (
              <button
                type="button"
                onClick={() => onSpeakText(aiAnalysis.spokenSummary || '')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-400/25 cursor-pointer transition-colors"
              >
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Read Debrief Aloud</span>
              </button>
            )}
          </div>
          {analyzeError ? (
            <p className="mt-3 text-sm text-rose-400">{analyzeError}</p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-8">
                <p className="text-sm leading-relaxed text-slate-200">{aiAnalysis?.spokenSummary}</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {aiAnalysis?.topTimeLossCorners?.map((item, idx) => (
                    <div key={idx} className="rounded-lg border border-white/[0.07] bg-white/[0.025] p-3.5">
                      <div className="font-display text-sm font-semibold text-amber-300">
                        {item.cornerName}
                      </div>
                      <p className="mt-1 text-xs text-slate-300">{item.diagnosis}</p>
                      <p className="mt-1.5 text-xs font-medium text-cyan-300">Fix: {item.fix}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-white/[0.025] p-4 lg:col-span-4">
                <div className="font-display text-sm font-semibold text-slate-100">
                  Recommended Setup Tweaks
                </div>
                <ul className="mt-2.5 divide-y divide-white/[0.06] text-xs text-slate-300">
                  {aiAnalysis?.setupTweaks?.map((tweak, i) => (
                    <li key={i} className="py-2 first:pt-0 last:pb-0">
                      {tweak}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Corner-by-Corner Telemetry Breakdown Table */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#111622] p-5">
        <h2 className="font-display text-lg font-semibold text-slate-100">
          Corner-by-Corner Breakdown
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] font-medium text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Corner</th>
                <th className="px-3 py-2.5 text-right font-medium">Brake Delta</th>
                <th className="px-3 py-2.5 text-right font-medium">Entry Delta</th>
                <th className="px-3 py-2.5 text-right font-medium">Apex Delta</th>
                <th className="px-3 py-2.5 text-right font-medium">Exit Delta</th>
                <th className="px-3 py-2.5 text-right font-medium">Trail Score</th>
                <th className="px-3 py-2.5 text-right font-medium">Time Lost</th>
                <th className="py-2.5 pl-4 font-medium">Engineer Finding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {cornerComparisons.map((row) => {
                const selected = row.cornerId === selectedCorner?.id;
                return (
                  <tr
                    key={row.cornerId}
                    onClick={() => {
                      setSelectedCornerId(row.cornerId);
                      setTraceScope('corner');
                    }}
                    className={`cursor-pointer transition-colors hover:bg-white/[0.03] ${
                      selected ? 'bg-cyan-400/[0.08]' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-4 font-medium text-slate-100 whitespace-nowrap">
                      T{row.cornerNumber} · {row.cornerName}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                        row.brakingDeltaMeters > 6 ? 'text-rose-400' : 'text-slate-300'
                      }`}
                    >
                      {formatBrakeDeltaMeters(row.brakingDeltaMeters)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                      {row.entrySpeedDeltaKmh >= 0 ? `+${row.entrySpeedDeltaKmh}` : row.entrySpeedDeltaKmh}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                      {row.minApexSpeedDeltaKmh >= 0 ? `+${row.minApexSpeedDeltaKmh}` : row.minApexSpeedDeltaKmh}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                      {row.exitSpeedDeltaKmh >= 0 ? `+${row.exitSpeedDeltaKmh}` : row.exitSpeedDeltaKmh}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-cyan-400">
                      {row.trailBrakingScore}%
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                        row.timeLostSec > 0.08 ? 'text-amber-400' : 'text-emerald-400'
                      }`}
                    >
                      {formatDelta(row.timeLostSec)}
                    </td>
                    <td className="py-2.5 pl-4 text-slate-300">{row.primaryIssue}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
