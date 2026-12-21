import type { DriverProfile, SimConnectionStatus } from '../types/telemetry';
import { createDefaultDriverProfile } from './driverLearning';

export type RigShortcutAction =
  | 'view_pitwall'
  | 'view_cockpit'
  | 'view_telemetry'
  | 'view_progress'
  | 'view_setup'
  | 'toggle_live_voice'
  | 'toggle_mute'
  | 'ask_pit_status'
  | 'open_quick_guide';

export interface RigShortcutSpec {
  key: string;
  label: string;
  description: string;
  action: RigShortcutAction;
}

export const RIG_SHORTCUT_SPECS: RigShortcutSpec[] = [
  { key: 'D', label: 'D', description: 'Drive (Cockpit HUD)', action: 'view_cockpit' },
  { key: 'P', label: 'P', description: 'Pit Wall Overview', action: 'view_pitwall' },
  { key: 'T', label: 'T', description: 'Live Telemetry', action: 'view_telemetry' },
  { key: 'V', label: 'V', description: 'Live Voice Mic', action: 'toggle_live_voice' },
  { key: 'M', label: 'M', description: 'Mute / Unmute Radio', action: 'toggle_mute' },
  { key: 'R', label: 'R', description: 'Ask Pit Strategy Check', action: 'ask_pit_status' },
  { key: '?', label: '?', description: 'Quick Start & Shortcuts', action: 'open_quick_guide' },
];

export interface ShortcutKeyInput {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  targetTagName?: string | null;
  targetIsContentEditable?: boolean;
  hasOpenModal?: boolean;
}

/**
 * Resolves single-key rig shortcuts safely so typing inside inputs, textareas,
 * or selects—or holding OS modifiers—never hijacks normal typing.
 */
export function resolveRigShortcutAction(input: ShortcutKeyInput): RigShortcutAction | null {
  if (input.ctrlKey || input.metaKey || input.altKey) return null;
  if (input.hasOpenModal) return null;

  const tag = (input.targetTagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || input.targetIsContentEditable) {
    return null;
  }

  const normalized = input.key.trim().toLowerCase();
  switch (normalized) {
    case 'd':
      return 'view_cockpit';
    case 'p':
      return 'view_pitwall';
    case 't':
      return 'view_telemetry';
    case 'v':
      return 'toggle_live_voice';
    case 'm':
      return 'toggle_mute';
    case 'r':
      return 'ask_pit_status';
    case '?':
      return 'open_quick_guide';
    default:
      return null;
  }
}

export interface ReadinessChecklistSummary {
  step1SimDone: boolean;
  step2TrackDone: boolean;
  step3AudioDone: boolean;
  completedCount: number;
  headline: string;
}

export function evaluateReadinessChecklist(params: {
  wsConnected: boolean;
  simStatus: SimConnectionStatus;
  externalStreamActive: boolean;
  isLiveRunning: boolean;
  voiceEnabled: boolean;
  audioUnlocked: boolean;
}): ReadinessChecklistSummary {
  const step1SimDone = params.wsConnected || params.simStatus.gameRunning || params.externalStreamActive;
  const step2TrackDone =
    params.isLiveRunning ||
    (params.externalStreamActive && params.simStatus.connectionState === 'on_track');
  const step3AudioDone = params.voiceEnabled && params.audioUnlocked;

  const completedCount = [step1SimDone, step2TrackDone, step3AudioDone].filter(Boolean).length;
  const headline = step2TrackDone
    ? params.externalStreamActive
      ? `${params.simStatus.gameName ?? 'Simulator'} connected live on track`
      : 'Practice Demo active — real-time coaching running'
    : params.simStatus.gameRunning
      ? `${params.simStatus.gameName ?? 'Simulator'} detected — drive out on track to begin`
      : '3-step quick setup: connect simulator or launch a practice lap';

  return {
    step1SimDone,
    step2TrackDone,
    step3AudioDone,
    completedCount,
    headline,
  };
}

export type ImportedProfileResult =
  | { ok: true; profile: DriverProfile }
  | { ok: false; error: string };

/**
 * Validates and normalizes an exported DriverProfile JSON backup so importing old
 * or malformed files never crashes the profile engine.
 */
export function parseImportedDriverProfileJson(rawText: string): ImportedProfileResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Invalid JSON file. Choose a valid ApexEngineer profile backup.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup file does not contain a valid driver profile object.' };
  }

  const rec = parsed as Record<string, unknown>;
  const habitsObj =
    rec.habits && typeof rec.habits === 'object' && !Array.isArray(rec.habits)
      ? (rec.habits as Record<string, unknown>)
      : null;

  if (!habitsObj || typeof habitsObj.lapsAnalyzed !== 'number') {
    return {
      ok: false,
      error: 'Unrecognized backup format — missing driver habits metrics.',
    };
  }

  const base = createDefaultDriverProfile(Boolean(rec.isNewToGame));
  const skillTier =
    rec.skillTier === 'newcomer' ||
    rec.skillTier === 'developing' ||
    rec.skillTier === 'competitive' ||
    rec.skillTier === 'pro'
      ? rec.skillTier
      : base.skillTier;

  const primaryGoal =
    rec.primaryGoal === 'consistency' ||
    rec.primaryGoal === 'pace' ||
    rec.primaryGoal === 'endurance'
      ? rec.primaryGoal
      : base.primaryGoal;

  const numOr = (val: unknown, fallback: number): number =>
    typeof val === 'number' && Number.isFinite(val) ? val : fallback;

  const merged: DriverProfile = {
    driverName:
      typeof rec.driverName === 'string' && rec.driverName.trim()
        ? rec.driverName.trim().slice(0, 60)
        : base.driverName,
    skillTier,
    isNewToGame: typeof rec.isNewToGame === 'boolean' ? rec.isNewToGame : base.isNewToGame,
    primaryGoal,
    habits: {
      lapsAnalyzed: Math.max(0, Math.round(numOr(habitsObj.lapsAnalyzed, 0))),
      lateBrakeCount: Math.max(0, Math.round(numOr(habitsObj.lateBrakeCount, 0))),
      lockupCount: Math.max(0, Math.round(numOr(habitsObj.lockupCount, 0))),
      exitSnapCount: Math.max(0, Math.round(numOr(habitsObj.exitSnapCount, 0))),
      offTrackCount: Math.max(0, Math.round(numOr(habitsObj.offTrackCount, 0))),
      avgTrailBrakeScore: Math.max(0, Math.min(100, numOr(habitsObj.avgTrailBrakeScore, base.habits.avgTrailBrakeScore))),
      avgDeltaSec: numOr(habitsObj.avgDeltaSec, base.habits.avgDeltaSec),
      brakingConsistencyPct: Math.max(
        0,
        Math.min(100, numOr(habitsObj.brakingConsistencyPct, base.habits.brakingConsistencyPct))
      ),
      ...(typeof habitsObj.observedFuelPerLapLiters === 'number' &&
      Number.isFinite(habitsObj.observedFuelPerLapLiters)
        ? { observedFuelPerLapLiters: habitsObj.observedFuelPerLapLiters }
        : {}),
      ...(typeof habitsObj.observedWearPerLapPct === 'number' &&
      Number.isFinite(habitsObj.observedWearPerLapPct)
        ? { observedWearPerLapPct: habitsObj.observedWearPerLapPct }
        : {}),
    },
    learnedStrengths: Array.isArray(rec.learnedStrengths)
      ? rec.learnedStrengths.filter((s): s is string => typeof s === 'string').slice(0, 12)
      : base.learnedStrengths,
    learnedWeaknesses: Array.isArray(rec.learnedWeaknesses)
      ? rec.learnedWeaknesses.filter((s): s is string => typeof s === 'string').slice(0, 12)
      : base.learnedWeaknesses,
    ...(rec.cornerMemory && typeof rec.cornerMemory === 'object' && !Array.isArray(rec.cornerMemory)
      ? { cornerMemory: rec.cornerMemory as DriverProfile['cornerMemory'] }
      : {}),
    ...(Array.isArray(rec.historyLog)
      ? { historyLog: rec.historyLog as DriverProfile['historyLog'] }
      : {}),
    ...(rec.classStats && typeof rec.classStats === 'object' && !Array.isArray(rec.classStats)
      ? { classStats: rec.classStats as DriverProfile['classStats'] }
      : {}),
  };

  return { ok: true, profile: merged };
}
