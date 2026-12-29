import { useState, useMemo, useEffect } from 'react';
import {
  AlertTriangle,
  Award,
  CheckSquare,
  FilePlus2,
  Film,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  Volume2,
  Wrench,
} from 'lucide-react';
import { extractAndPublishAiStatus } from '../utils/aiStatus';
import type { AiPostRaceBrief, CoachSettings, DriverProfile, RaceReport } from '../types/telemetry';
import { formatDelta, formatLapTime } from '../engine/coachRules';
import { recalculateReportProjection } from '../engine/raceReport';
import { buildStintDegradationSeries } from '../engine/hmiAudio';
import { formatSessionTypeLabel } from '../engine/sessionPhase';
import { TRACKS } from '../data/circuitsAndCars';
import { PostRaceLineMap } from './PostRaceLineMap';
import { AiDebriefPresentationModal } from './AiDebriefPresentationModal';
import { unlockAudioPlayback } from '../utils/radioAudio';
import { formatBrakeDeltaMeters } from '../utils/formatters';

interface RaceReportsViewProps {
  reports: RaceReport[];
  activeTrackName: string;
  activeCarName: string;
  capturedLapsCount: number;
  language?: 'en';
  coachSettings?: CoachSettings;
  driverProfile?: DriverProfile;
  onGenerateReport: () => void;
  onUpdateReportAiBrief: (reportId: string, brief: AiPostRaceBrief) => void;
  onDeleteReport: (reportId: string) => void;
  onSpeakText: (text: string) => void;
  onOpenTelemetry?: () => void;
}

const GREEK_SCRIPT_RE = /[\u0370-\u03FF\u1F00-\u1FFF]/;

export function RaceReportsView({
  reports,
  activeTrackName,
  activeCarName,
  capturedLapsCount,
  coachSettings,
  driverProfile,
  onGenerateReport,
  onUpdateReportAiBrief,
  onDeleteReport,
  onSpeakText,
}: RaceReportsViewProps) {
  const [selectedReportId, setSelectedReportId] = useState<string>(reports[0]?.id ?? '');
  const [enabledFixIds, setEnabledFixIds] = useState<string[]>([]);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [selectedCornerId, setSelectedCornerId] = useState<string>('');
  const [guidedCornerIdx, setGuidedCornerIdx] = useState<number>(0);
  const [showAllFixes, setShowAllFixes] = useState<boolean>(false);
  const [isPresentationOpen, setIsPresentationOpen] = useState(false);

  useEffect(() => {
    if (reports.length === 0) {
      setSelectedReportId('');
      return;
    }
    if (!reports.some((r) => r.id === selectedReportId)) {
      setSelectedReportId(reports[0].id);
    }
  }, [reports, selectedReportId]);

  const selectedReport =
    reports.find((r) => r.id === selectedReportId) ?? reports[0] ?? null;
  const englishAiBrief =
    selectedReport?.aiBrief && !GREEK_SCRIPT_RE.test(JSON.stringify(selectedReport.aiBrief))
      ? selectedReport.aiBrief
      : null;

  useEffect(() => {
    if (!selectedReport) {
      setEnabledFixIds([]);
      setSelectedCornerId('');
      return;
    }
    setEnabledFixIds(selectedReport.mistakeFixes.map((f) => f.id));
    const reportTrack = TRACKS.find((t) => t.id === selectedReport.trackId) ?? TRACKS[0];
    const topCornerId =
      selectedReport.mistakeFixes.find((f) => f.cornerId)?.cornerId ??
      [...selectedReport.cornerComparisons].sort((a, b) => b.timeLostSec - a.timeLostSec)[0]
        ?.cornerId ??
      reportTrack.corners[0]?.id ??
      '';
    setSelectedCornerId(topCornerId);
    setGuidedCornerIdx(0);
    setAiError(null);
  }, [selectedReport?.id]);

  const topGuidedCorners = useMemo(() => {
    if (!selectedReport) return [];
    return [...selectedReport.cornerComparisons]
      .filter((c) => c.timeLostSec > 0.01)
      .sort((a, b) => b.timeLostSec - a.timeLostSec)
      .slice(0, 3);
  }, [selectedReport]);

  const guidedCorner = topGuidedCorners[guidedCornerIdx] ?? topGuidedCorners[0] ?? null;
  const guidedFix = useMemo(() => {
    if (!selectedReport || !guidedCorner) return null;
    return selectedReport.mistakeFixes.find((f) => f.cornerId === guidedCorner.cornerId) ?? null;
  }, [selectedReport, guidedCorner]);

  const projection = useMemo(() => {
    if (!selectedReport) return null;
    return recalculateReportProjection(selectedReport, enabledFixIds);
  }, [selectedReport, enabledFixIds]);

  const degradationSeries = useMemo(() => {
    if (!selectedReport || selectedReport.lapSummaries.length === 0) return null;
    return buildStintDegradationSeries(selectedReport.lapSummaries);
  }, [selectedReport]);

  const toggleFix = (fixId: string) => {
    setEnabledFixIds((prev) =>
      prev.includes(fixId) ? prev.filter((id) => id !== fixId) : [...prev, fixId]
    );
  };

  const handleGenerateAiDebrief = async () => {
    if (!selectedReport) return;
    unlockAudioPlayback();
    setIsPresentationOpen(true);
    setIsGeneratingAi(true);
    setAiError(null);
    try {
      const resp = await fetch('/api/coach/post-race-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          report: selectedReport,
          language: 'en',
        }),
      });
      const data = await resp.json();
      extractAndPublishAiStatus(resp.status, data);
      if (!resp.ok || !data.brief) {
        setAiError(data.error || 'Could not generate AI post-race debrief.');
      } else {
        onUpdateReportAiBrief(selectedReport.id, data.brief as AiPostRaceBrief);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Network error contacting AI engineer.');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const formatReportTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('en-GB', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Clean Flat Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-100">
            Post-Race Reports
          </h1>
          <p className="mt-1 text-[13px] text-slate-400">
            {`${activeTrackName} · ${activeCarName} · ${capturedLapsCount} captured laps`}
          </p>
        </div>
        {selectedReport && (
          <button
            type="button"
            onClick={onGenerateReport}
            data-testid="generate-race-report-btn"
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New Report from Stint</span>
          </button>
        )}
      </div>

      {!selectedReport || !projection ? (
        <section className="flex flex-col items-center justify-center py-16 text-center">
          <Award className="h-10 w-10 text-cyan-400/80" aria-hidden="true" />
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-100">
            No Reports Yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-slate-400">
            Finish a stint in your simulator or generate a report now to review corner mistakes, fixes, and potential lap time gain.
          </p>
          <button
            type="button"
            onClick={onGenerateReport}
            data-testid="empty-generate-race-report-btn"
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-cyan-500 px-5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            <span>Generate Report from Current Stint</span>
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left Archive List — flat hairline rows */}
          <aside className="lg:col-span-4">
            <div className="mb-3 flex items-center justify-between text-xs">
              <h2 className="font-semibold text-slate-200">
                Archive ({reports.length})
              </h2>
              <span className="text-slate-500">Select report</span>
            </div>

            <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
              {reports.map((rep) => {
                const active = rep.id === selectedReport.id;
                return (
                  <div
                    key={rep.id}
                    className={`py-3 transition-colors ${
                      active ? 'bg-cyan-500/8 -mx-3 px-3 rounded-lg border-transparent' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedReportId(rep.id)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className={`truncate text-[13px] font-semibold ${active ? 'text-cyan-200' : 'text-slate-100'}`}>
                          {rep.trackName}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-400">
                          {rep.carName} · {formatReportTime(rep.createdAtIso)}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                          {formatSessionTypeLabel(rep.sessionType) && (
                            <span
                              className={
                                rep.sessionType === 'race'
                                  ? 'text-emerald-400 font-medium'
                                  : rep.sessionType === 'qualifying'
                                    ? 'text-amber-300 font-medium'
                                    : 'text-cyan-300 font-medium'
                              }
                            >
                              {formatSessionTypeLabel(rep.sessionType)}
                            </span>
                          )}
                          <span className="text-slate-400">
                            {rep.lapsCompleted}L · {formatLapTime(rep.bestLapSec)}
                          </span>
                          <span className="font-medium text-emerald-400">
                            {rep.fieldSize <= 1
                              ? `-${rep.fixableGainPerLapSec.toFixed(2)}s/L`
                              : !rep.positionKnown || rep.finishPosition < 1
                                ? `-${rep.fixableGainPerLapSec.toFixed(2)}s/L`
                                : `P${rep.finishPosition} → P${rep.projectedPosition}`}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteReport(rep.id)}
                        aria-label="Delete report"
                        className="rounded-md p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Right Detailed Report Stage */}
          <div className="flex flex-col gap-8 lg:col-span-8">
            {/* Hero Position & Time Gain Strip */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="text-xs text-cyan-400">
                    {selectedReport.simName} · {selectedReport.carClass} ·{' '}
                    {formatSessionTypeLabel(selectedReport.sessionType) ??
                      (selectedReport.sessionMode === 'live_race' ? 'Live Race' : 'Practice Stint')}
                  </div>
                  <h2 className="mt-1 font-display text-lg font-semibold text-slate-100">
                    {selectedReport.trackName} — {selectedReport.carName}
                  </h2>
                </div>
                <div className="font-mono text-xs text-slate-400 tabular-nums">
                  Consistency{' '}
                  <span className="font-semibold text-slate-100">{selectedReport.consistencyPct}%</span>
                  {' · '}Trail-Brake{' '}
                  <span className="font-semibold text-cyan-400">{selectedReport.trailBrakingScore}/100</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 border-y border-white/[0.06] py-4 font-mono tabular-nums sm:grid-cols-5">
                <div>
                  <div className="font-sans text-[11px] text-slate-500">Current Best</div>
                  <div className="mt-1 text-base font-bold text-slate-100">
                    {formatLapTime(selectedReport.bestLapSec)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-500">
                    Ref {formatLapTime(selectedReport.referenceLapSec)}
                  </div>
                </div>

                <div>
                  <div className="font-sans text-[11px] text-slate-500">Projected Best</div>
                  <div className="mt-1 text-base font-bold text-cyan-300">
                    {formatLapTime(projection.projectedBestLapSec)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-500">With active fixes</div>
                </div>

                <div>
                  <div className="font-sans text-[11px] text-slate-500">Gain / Lap</div>
                  <div className="mt-1 text-base font-bold text-emerald-400">
                    -{projection.selectedGainPerLapSec.toFixed(2)}s
                  </div>
                  <div className="font-sans text-[11px] text-slate-500">
                    {enabledFixIds.length}/{selectedReport.mistakeFixes.length} active
                  </div>
                </div>

                <div>
                  <div className="font-sans text-[11px] text-slate-500">
                    {`Race Gain (${selectedReport.raceDistanceLaps}L)`}
                  </div>
                  <div className="mt-1 text-base font-bold text-emerald-400">
                    -{projection.totalRaceTimeSavedSec.toFixed(1)}s
                  </div>
                  <div className="font-sans text-[11px] text-slate-500">Full stint</div>
                </div>

                <div>
                  <div className="font-sans text-[11px] text-slate-500">
                    {selectedReport.fieldSize <= 1
                      ? 'Format'
                      : !selectedReport.positionKnown || selectedReport.finishPosition < 1
                        ? 'Analysis'
                        : 'Position Gain'}
                  </div>
                  <div
                    className="mt-1 text-base font-bold text-amber-300"
                    data-testid="projected-position-readout"
                  >
                    {selectedReport.fieldSize <= 1
                      ? 'Solo'
                      : !selectedReport.positionKnown || selectedReport.finishPosition < 1
                        ? 'Pace Only'
                        : `P${selectedReport.finishPosition} → P${projection.projectedPosition}`}
                  </div>
                  <div className="font-sans text-[11px] text-emerald-400">
                    {selectedReport.fieldSize <= 1
                      ? `-${projection.selectedGainPerLapSec.toFixed(2)}s/lap`
                      : !selectedReport.positionKnown || selectedReport.finishPosition < 1
                        ? `-${projection.selectedGainPerLapSec.toFixed(2)}s/L`
                        : `+${projection.positionsGained} pos`}
                  </div>
                </div>
              </div>
            </section>

            {/* Guided Single-Corner Coaching Flow (Track Titan style) */}
            {guidedCorner && (
              <section
                data-testid="guided-coaching-flow"
                className="rounded-xl border border-white/[0.08] bg-[#101520] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-medium text-cyan-400">
                      Guided Coaching Flow · Focus {guidedCornerIdx + 1} of {topGuidedCorners.length}
                    </div>
                    <h3 className="mt-0.5 font-display text-base font-semibold text-slate-100">
                      Fix T{guidedCorner.cornerNumber} · {guidedCorner.cornerName} First
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCornerId(guidedCorner.cornerId);
                        document
                          .querySelector('[data-testid="post-race-line-map"]')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      className="inline-flex h-8 items-center rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.05] cursor-pointer whitespace-nowrap"
                    >
                      Show on map
                    </button>
                    {topGuidedCorners.length > 1 && (
                      <button
                        type="button"
                        data-testid="guided-next-corner-btn"
                        onClick={() => {
                          const next = (guidedCornerIdx + 1) % topGuidedCorners.length;
                          setGuidedCornerIdx(next);
                          setSelectedCornerId(topGuidedCorners[next].cornerId);
                        }}
                        className="inline-flex h-8 items-center rounded-lg bg-cyan-500 px-3 text-xs font-semibold text-slate-950 hover:bg-cyan-400 cursor-pointer whitespace-nowrap"
                      >
                        Next corner →
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-4 sm:grid-cols-3">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">1. Where you lost time</div>
                    <div className="mt-1 font-mono text-lg font-bold text-amber-400 tabular-nums">
                      +{guidedCorner.timeLostSec.toFixed(2)}s / lap
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                      Brake {formatBrakeDeltaMeters(guidedCorner.brakingDeltaMeters)} · Apex {guidedCorner.minApexSpeedDeltaKmh >= 0 ? `+${guidedCorner.minApexSpeedDeltaKmh}` : guidedCorner.minApexSpeedDeltaKmh} km/h
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-500">2. What happened vs Ref</div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-200">
                      {guidedFix?.watchOutDetail || guidedCorner.primaryIssue}
                    </p>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-500">3. Try this next lap</div>
                    <p className="mt-1 text-xs leading-relaxed text-emerald-300">
                      {guidedFix?.howToFix || guidedCorner.primaryIssue}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onSpeakText(
                          `Turn ${guidedCorner.cornerNumber} ${guidedCorner.cornerName}: ${guidedFix?.howToFix || guidedCorner.primaryIssue}`
                        )
                      }
                      className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                      <span>Hear cue</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            <PostRaceLineMap
              report={selectedReport}
              selectedCornerId={selectedCornerId}
              onSelectCorner={setSelectedCornerId}
              driverProfile={driverProfile}
              language="en"
            />

            {/* AI Chief Engineer Debrief */}
            <section className="space-y-4 border-t border-white/[0.06] pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-100">
                    AI Engineer Debrief
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Personalized action plan based on your stint telemetry.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioPlayback();
                      setIsPresentationOpen(true);
                    }}
                    data-testid="open-presentation-btn"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.05] cursor-pointer whitespace-nowrap"
                  >
                    <Film className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>Slides</span>
                  </button>
                  {englishAiBrief?.spokenSummary && (
                    <button
                      type="button"
                      onClick={() => onSpeakText(englishAiBrief.spokenSummary)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.05] cursor-pointer whitespace-nowrap"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>Read Aloud</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleGenerateAiDebrief}
                    disabled={isGeneratingAi}
                    data-testid="generate-ai-report-btn"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-500/15 px-3.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500 hover:text-slate-950 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {isGeneratingAi
                        ? 'Analyzing…'
                        : englishAiBrief
                          ? 'Refresh Debrief'
                          : 'Generate AI Debrief'}
                    </span>
                  </button>
                </div>
              </div>

              {aiError && (
                <div className="rounded-lg bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
                  {aiError}
                </div>
              )}

              {englishAiBrief ? (
                <div className="space-y-5" data-testid="ai-post-race-brief">
                  <div className="space-y-1.5">
                    <div className="font-display text-sm font-semibold text-cyan-300">
                      {englishAiBrief.headline}
                    </div>
                    <p className="text-[13px] leading-relaxed text-slate-200">
                      {englishAiBrief.executiveSummary}
                    </p>
                    <div className="flex items-center gap-2 pt-1 text-xs font-medium text-emerald-400">
                      <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{englishAiBrief.positionGainVerdict}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-6 border-t border-white/[0.06] pt-5 md:grid-cols-2">
                    <div>
                      <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>What to Watch Out For</span>
                      </div>
                      <ul className="divide-y divide-white/[0.05] text-xs">
                        {englishAiBrief.watchOutFor?.map((w, i) => (
                          <li key={i} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="font-medium text-slate-100">{w.title}</div>
                            <p className="mt-0.5 text-slate-400">{w.detail}</p>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                        <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Fix Plan</span>
                      </div>
                      <ul className="divide-y divide-white/[0.05] text-xs">
                        {englishAiBrief.actionPlan?.map((a, i) => (
                          <li key={i} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-slate-100">{a.step}</span>
                              {typeof a.expectedGainSec === 'number' && (
                                <span className="font-mono text-emerald-400 tabular-nums shrink-0">
                                  -{a.expectedGainSec.toFixed(2)}s
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-slate-400">{a.howToFix}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Telemetry metrics are ready below. Click Generate AI Debrief for spoken engineer commentary.
                </p>
              )}
            </section>

            {/* Mistake Breakdown (Collapsible to avoid repeating Guided Coaching Flow) */}
            <section className="space-y-3 border-t border-white/[0.06] pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-100">
                    Mistake Fixes &amp; Time Simulator
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {selectedReport.mistakeFixes.length} fixes · Late {selectedReport.mistakeCounts.lateBrakes} · Lock {selectedReport.mistakeCounts.lockups} · Snap {selectedReport.mistakeCounts.exitSnaps} · Off {selectedReport.mistakeCounts.offTracks}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllFixes((prev) => !prev)}
                  aria-expanded={showAllFixes}
                  data-testid="toggle-all-fixes-btn"
                  className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.07] cursor-pointer whitespace-nowrap transition-colors"
                >
                  {showAllFixes
                    ? 'Hide full list'
                    : `Customize fixes (${enabledFixIds.length}/${selectedReport.mistakeFixes.length})`}
                </button>
              </div>

              {showAllFixes && (
              <div className="divide-y divide-white/[0.05] border-y border-white/[0.06]">
                {selectedReport.mistakeFixes.map((fix) => {
                  const enabled = enabledFixIds.includes(fix.id);
                  return (
                    <div
                      key={fix.id}
                      className={`py-4 transition-opacity ${enabled ? '' : 'opacity-50'}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => toggleFix(fix.id)}
                          aria-pressed={enabled}
                          className="flex min-w-0 flex-1 items-start gap-3 text-left cursor-pointer"
                        >
                          {enabled ? (
                            <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
                          ) : (
                            <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-100">
                                {fix.mistakeTitle}
                              </span>
                              <span className="font-mono text-xs text-cyan-400">{fix.cornerLabel}</span>
                              {fix.severity === 'high' && (
                                <span className="text-[11px] font-medium text-rose-400">· High impact</span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-amber-200/85">
                              {fix.watchOutDetail}
                            </p>
                            <p className="mt-1 text-xs text-slate-300">
                              {fix.howToFix}
                            </p>
                            {fix.setupTweak && (
                              <p className="mt-1 font-mono text-[11px] text-cyan-300/90">
                                Setup: {fix.setupTweak}
                              </p>
                            )}
                          </div>
                        </button>

                        <div className="flex shrink-0 flex-col items-end gap-1.5 text-right font-mono tabular-nums">
                          <div className="text-sm font-bold text-emerald-400">
                            -{fix.timeGainPerLapSec.toFixed(2)}s
                          </div>
                          {fix.cornerId && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCornerId(fix.cornerId!);
                                document
                                  .querySelector('[data-testid="post-race-line-map"]')
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }}
                              className="text-[11px] font-sans font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
                            >
                              Show on map ↑
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </section>

            {/* Stint Tire Degradation & Pace Trend Chart */}
            {degradationSeries && degradationSeries.points.length >= 1 && (
              <section
                className="space-y-3 border-t border-white/[0.06] pt-6"
                data-testid="stint-degradation-chart"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-100">
                      Stint Tire Degradation &amp; Pace
                    </h3>
                    <p className="text-xs text-slate-400">
                      {degradationSeries.points.length >= 2
                        ? `${
                            degradationSeries.wearDropPerLapPct !== null
                              ? `Avg wear ${degradationSeries.wearDropPerLapPct}%/lap`
                              : 'Wear N/A (no sensor)'
                          } · Pace drift ${degradationSeries.paceDropPerLapSec >= 0 ? '+' : ''}${degradationSeries.paceDropPerLapSec.toFixed(2)}s/lap${degradationSeries.cliffLapNumber ? ` · Cliff ~Lap ${degradationSeries.cliffLapNumber}` : ''}`
                        : 'Complete 2+ laps in a stint to plot wear slope and pace drop-off.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-cyan-400" />
                      <span>Lap Time</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          degradationSeries.hasMeasuredWear ? 'bg-amber-400' : 'bg-slate-600'
                        }`}
                      />
                      <span>
                        {degradationSeries.hasMeasuredWear ? 'Tire Life' : 'No wear telemetry'}
                      </span>
                    </span>
                  </div>
                </div>

                {degradationSeries.points.length >= 2 && (() => {
                  const pts = degradationSeries.points;
                  const w = 680;
                  const h = 156;
                  const padX = 36;
                  const padY = 20;
                  const plotW = w - padX * 2;
                  const plotH = h - padY * 2;
                  const minT = degradationSeries.bestLapSec - 0.25;
                  const maxT = Math.max(minT + 1.0, degradationSeries.slowestLapSec + 0.25);

                  const xAt = (i: number) => padX + (i / Math.max(1, pts.length - 1)) * plotW;
                  const yTime = (sec: number) => padY + (1 - (sec - minT) / (maxT - minT)) * plotH;
                  const yWear = (wear: number) => padY + (1 - wear / 100) * plotH;

                  const timePath = pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yTime(p.lapTimeSec).toFixed(1)}`)
                    .join(' ');
                  const wearPoints = degradationSeries.hasMeasuredWear
                    ? pts
                        .map((p, i) => ({ x: xAt(i), wear: p.avgTireWearPct }))
                        .filter((pt): pt is { x: number; wear: number } => pt.wear !== null)
                    : [];
                  const wearPath = wearPoints
                    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${yWear(pt.wear).toFixed(1)}`)
                    .join(' ');

                  return (
                    <div className="rounded-lg bg-[#0A0E16] p-3">
                      <svg
                        viewBox={`0 0 ${w} ${h}`}
                        className="h-40 w-full"
                        aria-label="Stint lap time and tire wear trend"
                      >
                        {[0, 0.5, 1].map((t) => {
                          const y = padY + t * plotH;
                          return (
                            <line
                              key={t}
                              x1={padX}
                              y1={y}
                              x2={w - padX}
                              y2={y}
                              stroke="#1E293B"
                              strokeDasharray="3 4"
                            />
                          );
                        })}
                        {wearPath && (
                          <path d={wearPath} fill="none" stroke="#FBBF24" strokeWidth="2" strokeDasharray="5 4" />
                        )}
                        <path d={timePath} fill="none" stroke="#22D3EE" strokeWidth="2.5" />
                        {pts.map((p, i) => {
                          const cx = xAt(i);
                          const cy = yTime(p.lapTimeSec);
                          return (
                            <g key={p.lapNumber}>
                              <circle
                                cx={cx}
                                cy={cy}
                                r={p.isCliff ? 5.5 : 3.5}
                                fill={p.isCliff ? '#F43F5E' : '#22D3EE'}
                                stroke="#0A0E16"
                                strokeWidth="1.5"
                              />
                              <text
                                x={cx}
                                y={h - 4}
                                textAnchor="middle"
                                fill="#8494AB"
                                fontSize="10"
                                fontFamily="JetBrains Mono, monospace"
                              >
                                L{p.lapNumber}
                              </text>
                              {p.isCliff && (
                                <text
                                  x={cx}
                                  y={Math.max(12, cy - 10)}
                                  textAnchor="middle"
                                  fill="#FB7185"
                                  fontSize="9"
                                  fontWeight="700"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  CLIFF
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  );
                })()}
              </section>
            )}

            {/* Lap Consistency Table */}
            {selectedReport.lapSummaries.length > 0 && (
              <section className="space-y-3 border-t border-white/[0.06] pt-6">
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Lap Breakdown
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-[11px] text-slate-500">
                        <th className="py-2 pr-4 font-medium">Lap</th>
                        <th className="px-3 py-2 text-right font-medium">Time</th>
                        <th className="px-3 py-2 text-right font-medium">Gap vs Ref</th>
                        <th className="px-3 py-2 text-right font-medium">Trail</th>
                        <th className="py-2 pl-4 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                      {selectedReport.lapSummaries.map((lap) => (
                        <tr key={lap.lapNumber} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 pr-4 text-slate-200">Lap {lap.lapNumber}</td>
                          <td className="px-3 py-2.5 text-right text-slate-100">
                            {formatLapTime(lap.lapTimeSec)}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right ${
                              lap.deltaToRefSec > 1.5 ? 'text-amber-400' : 'text-cyan-300'
                            }`}
                          >
                            {formatDelta(lap.deltaToRefSec)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-cyan-400">
                            {lap.trailBrakeScore}/100
                          </td>
                          <td
                            className={`py-2.5 pl-4 text-right ${
                              lap.valid ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {lap.valid ? 'Valid' : 'Off-Track'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {selectedReport && (
        <AiDebriefPresentationModal
          isOpen={isPresentationOpen}
          onClose={() => setIsPresentationOpen(false)}
          report={selectedReport}
          driverProfile={driverProfile}
          language="en"
          isGeneratingAi={isGeneratingAi}
          aiError={aiError}
          coachSettings={coachSettings}
        />
      )}
    </div>
  );
}
