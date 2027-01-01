import type {
  CarProfile,
  CornerDefinition,
  RacecraftAdvice,
  TelemetryFrame,
  TrackProfile,
} from '../types/telemetry';
import { evaluateRacecraft } from './racecraft';

/**
 * Formats a corner label compactly for narrow radio headers so names
 * never awkwardly clip with ellipses mid-word (e.g. "T1 · Dunlop").
 */
export function formatShortCornerLabel(
  corner: CornerDefinition | null | undefined,
  fallback = 'On Track'
): string {
  if (!corner) return fallback;
  const cleaned = corner.name.replace(/\s*\(.*?\)\s*/g, '').trim();
  const shortName = cleaned.split(/[\s/\-–]+/).slice(0, 2).join(' ');
  const label = shortName.length > 16 ? `${shortName.slice(0, 15).trim()}…` : shortName;
  return `T${corner.number} · ${label || corner.name}`;
}

/**
 * Formats an existing callout cornerName string cleanly for narrow radio headers.
 * Converts "Turn 1 (Dunlop Bridge)" -> "T1 · Dunlop Bridge" (trimmed concisely).
 */
export function compactCalloutCornerName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Track';
  const match = trimmed.match(/^Turn\s+(\d+)\s*\(([^)]+)\)/i);
  if (match) {
    const turnNum = match[1];
    const nameWords = match[2].trim().split(/\s+/).slice(0, 2).join(' ');
    const clipped = nameWords.length > 14 ? `${nameWords.slice(0, 13).trim()}…` : nameWords;
    return `T${turnNum} · ${clipped}`;
  }
  const simpleMatch = trimmed.match(/^Turn\s+(\d+)\s*[—–\-:]\s*(.+)$/i);
  if (simpleMatch) {
    const nameWords = simpleMatch[2].trim().split(/\s+/).slice(0, 2).join(' ');
    return `T${simpleMatch[1]} · ${nameWords}`;
  }
  return trimmed.length > 18 ? `${trimmed.slice(0, 17).trim()}…` : trimmed;
}

/**
 * Returns true when the driver is in high-workload wheel-to-wheel traffic
 * (alongside, three-wide, defending closely, or yielding under blue flag)
 * where non-urgent coaching cues should automatically stay quiet so only
 * spotter, hazard, fuel-critical, and pit-speeding calls speak.
 */
export function isHighWorkloadTraffic(
  frame: TelemetryFrame,
  track: TrackProfile,
  car?: CarProfile,
  upcomingCorner?: CornerDefinition | null
): boolean {
  if (!frame.opponents || frame.opponents.length === 0) return false;
  if (frame.opponents.some((o) => o.isAlongside && !o.inPits)) return true;

  const effectiveCar: CarProfile =
    car ??
    ({
      id: 'default',
      name: frame.carName ?? 'Race Car',
      carClass: (frame.carClass as CarProfile['carClass']) ?? 'Hypercar',
      simSupported: ['lmu'],
      maxRpm: frame.maxRpm,
      shiftRpm: Math.round(frame.maxRpm * 0.92),
      topSpeedKmh: 330,
      optimalTireTempRange: [75, 95],
      defaultSetup: {} as CarProfile['defaultSetup'],
    });

  const nextCorner =
    upcomingCorner ??
    track.corners.find((c) => c.brakeMarkerPct > frame.lapDistPct) ??
    track.corners[0];
  const advice: RacecraftAdvice = evaluateRacecraft(frame, track, effectiveCar, nextCorner, 'en');
  if (
    advice.posture === 'three_wide' ||
    advice.posture === 'hold_line_car_alongside' ||
    advice.posture === 'blue_flag_yield'
  ) {
    return true;
  }
  if (
    advice.posture === 'defend_inside' &&
    advice.targetOpponent &&
    Math.abs(advice.targetOpponent.distanceMeters) <= 22
  ) {
    return true;
  }
  return false;
}

export interface GlanceableDriveCue {
  /** Ultra-short 2–4 word instruction designed for 0.2s peripheral glance */
  text: string;
  /** Peripheral tone driven by delta vs target */
  tone: 'brake' | 'apex' | 'exit' | 'approach' | 'standby';
  /** Distance to brake marker in meters when approaching */
  distToBrakeM: number | null;
}

/**
 * Produces a 2–4 word ultra-glanceable instruction for Drive HUD mode
 * (e.g. "100m · G3 · Brake", "APEX · G3 · Roll", "EXIT · Full Gas").
 */
export function buildGlanceableCue(
  frame: TelemetryFrame,
  track: TrackProfile,
  activeCorner: CornerDefinition | null,
  upcomingCorner: CornerDefinition,
  options?: { isLiveRunning?: boolean; externalStreamActive?: boolean; inGarage?: boolean }
): GlanceableDriveCue {
  if (options?.inGarage) {
    return { text: 'PIT LANE · Limiter 60', tone: 'standby', distToBrakeM: null };
  }
  if (!options?.isLiveRunning && !options?.externalStreamActive) {
    return { text: 'STANDBY · Ready', tone: 'standby', distToBrakeM: null };
  }

  const corner = activeCorner ?? upcomingCorner;
  const pct = frame.lapDistPct;
  const trackLenM = track.lengthKm * 1000;
  const rawDistM = ((upcomingCorner.brakeMarkerPct - pct + 1) % 1) * trackLenM;
  const roundedDistM = Math.max(25, Math.round(rawDistM / 25) * 25);

  if (activeCorner) {
    if (pct < activeCorner.apexPct - 0.008) {
      return {
        text: `BRAKE · G${activeCorner.targetGear} · T${activeCorner.number}`,
        tone: 'brake',
        distToBrakeM: null,
      };
    }
    if (pct <= activeCorner.apexPct + 0.015) {
      return {
        text: `APEX · G${activeCorner.targetGear} · Roll`,
        tone: 'apex',
        distToBrakeM: null,
      };
    }
    return {
      text: `EXIT · Full Gas`,
      tone: 'exit',
      distToBrakeM: null,
    };
  }

  if (roundedDistM <= 250) {
    return {
      text: `${roundedDistM}m · G${corner.targetGear} · Brake`,
      tone: 'brake',
      distToBrakeM: roundedDistM,
    };
  }

  return {
    text: `T${corner.number} · G${corner.targetGear} · ${corner.targetApexSpeedKmh} kph`,
    tone: 'approach',
    distToBrakeM: roundedDistM,
  };
}

/**
 * Returns peripheral delta visual state for the 0.2s Drive HUD bar.
 */
export function getDeltaGlowState(deltaSec: number): {
  kind: 'faster' | 'slower' | 'neutral';
  barPct: number;
} {
  if (!Number.isFinite(deltaSec) || Math.abs(deltaSec) < 0.03) {
    return { kind: 'neutral', barPct: 0 };
  }
  const clamped = Math.min(1.5, Math.abs(deltaSec));
  const barPct = Math.round((clamped / 1.5) * 50);
  return {
    kind: deltaSec < 0 ? 'faster' : 'slower',
    barPct,
  };
}

export interface SpotterBarState {
  left: boolean;
  right: boolean;
  threeWide: boolean;
  closingBehind: boolean;
  headline: string | null;
}

/**
 * Produces Racelab/CrewChief-style left/right spotter bar state from live opponents.
 */
export function getSpotterBarState(frame: TelemetryFrame): SpotterBarState {
  const opponents = frame.opponents ?? [];
  let left = false;
  let right = false;
  let closingBehind = false;

  for (const opp of opponents) {
    if (opp.inPits) continue;
    if (opp.isAlongside) {
      if (opp.lateralSide === 'left') left = true;
      else if (opp.lateralSide === 'right') right = true;
      else {
        left = true;
        right = true;
      }
    } else if (opp.distanceMeters < 0 && Math.abs(opp.distanceMeters) <= 45 && opp.closingSpeedKmh >= 18) {
      closingBehind = true;
    }
  }

  const threeWide = left && right;
  const headline = threeWide
    ? 'THREE-WIDE · Hold Line'
    : left
      ? 'CAR LEFT'
      : right
        ? 'CAR RIGHT'
        : closingBehind
          ? 'FASTER CAR CLOSING'
          : null;

  return { left, right, threeWide, closingBehind, headline };
}

export type SimDiagnosticMode =
  | 'live'
  | 'demo'
  | 'lmu_waiting_plugin'
  | 'sim_menus'
  | 'standby';

export interface SimConnectionDiagnostic {
  mode: SimDiagnosticMode;
  badge: string;
  isSampleData: boolean;
  title: string;
  detail: string | null;
  fixSteps: string[] | null;
}

/**
 * Classifies the live telemetry link honestly so new users never confuse
 * standby preview numbers with real car data, and surfaces actionable LMU
 * Shared Memory plugin guidance when the game runs without sending packets.
 */
export function getSimConnectionDiagnostic(
  simStatus: import('../types/telemetry').SimConnectionStatus | undefined,
  externalStreamActive: boolean,
  isLiveRunning: boolean
): SimConnectionDiagnostic {
  if (externalStreamActive) {
    return {
      mode: 'live',
      badge: 'Live',
      isSampleData: false,
      title: `${simStatus?.gameName ?? 'Simulator'} Connected Live`,
      detail: null,
      fixSteps: null,
    };
  }

  if (simStatus?.gameRunning) {
    const isLmuOrRf2 =
      simStatus.simId === 'lmu' ||
      simStatus.simId === 'rf2' ||
      /le mans ultimate|rfactor/i.test(simStatus.gameName ?? '');

    if (
      isLmuOrRf2 &&
      simStatus.source === 'none' &&
      simStatus.connectionState !== 'on_track'
    ) {
      return {
        mode: 'lmu_waiting_plugin',
        badge: 'Plugin Check',
        isSampleData: true,
        title: `${simStatus.gameName ?? 'Le Mans Ultimate'} detected — waiting for telemetry`,
        detail:
          'The game is open, but live car packets are not arriving yet. This is usually the read-only shared memory plugin.',
        fixSteps: [
          'Confirm rFactor2SharedMemoryMapPlugin64.dll is inside Le Mans Ultimate/Plugins.',
          'Open UserData/player/CustomPluginVariables.JSON and set Enabled to 1.',
          'Click Track in LMU so the car loads out of the main menu.',
        ],
      };
    }

    return {
      mode: 'sim_menus',
      badge: 'In Menus',
      isSampleData: true,
      title: `${simStatus.gameName ?? 'Simulator'} is in Menus`,
      detail: 'Drive out of the garage onto track to replace preview data with live telemetry.',
      fixSteps: null,
    };
  }

  if (isLiveRunning) {
    return {
      mode: 'demo',
      badge: 'Demo Mode',
      isSampleData: true,
      title: 'Practice Demo Active',
      detail: 'Simulated lap running so you can test live coaching, voice radio, and traces.',
      fixSteps: null,
    };
  }

  return {
    mode: 'standby',
    badge: 'Preview Data',
    isSampleData: true,
    title: 'Waiting for Simulator',
    detail: 'Numbers shown right now are a sample preview — connect your sim or start Practice Demo.',
    fixSteps: null,
  };
}
