import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompanionHudUrl,
  buildSupportDiagnosticsReport,
  buildTodayGoal,
  computeThenVsNowSummary,
} from './coachingExperience';
import { createDefaultDriverProfile } from './driverLearning';
import type { CoachSettings, DriverSkillMetrics, TelemetryFrame } from '../types/telemetry';

test('computeThenVsNowSummary handles empty history honestly and compares first vs latest stints', () => {
  const fresh = createDefaultDriverProfile(true);
  fresh.historyLog = [];
  const emptySummary = computeThenVsNowSummary(fresh);
  assert.equal(emptySummary.hasComparison, false);
  assert.equal(emptySummary.metrics.length, 0);

  fresh.historyLog = [
    {
      timestampMs: 1000,
      lapNumber: 1,
      trackId: 'lemans',
      carClass: 'Hypercar',
      avgDeltaSec: 1.25,
      avgTrailBrakeScore: 62,
      brakingConsistencyPct: 68,
    },
    {
      timestampMs: 2000,
      lapNumber: 8,
      trackId: 'lemans',
      carClass: 'Hypercar',
      avgDeltaSec: 0.72,
      avgTrailBrakeScore: 76,
      brakingConsistencyPct: 81,
    },
  ];
  const progress = computeThenVsNowSummary(fresh);
  assert.equal(progress.hasComparison, true);
  assert.ok(progress.headline.includes('0.53s faster'));
  assert.equal(progress.metrics[0].deltaText, '+13%');
  assert.equal(progress.metrics[0].improved, true);
  assert.equal(progress.metrics[2].deltaText, '-0.53s');
  assert.equal(progress.metrics[2].improved, true);
});

test('buildTodayGoal cycles cleanly between corner drill, trail-braking, and clean laps', () => {
  const profile = createDefaultDriverProfile(true);
  profile.habits.avgTrailBrakeScore = 72;
  profile.habits.lapsAnalyzed = 2;

  const frame = { lapNumber: 2, offTrackRisk: 0.1 } as TelemetryFrame;
  const skillMetrics = {
    topLossDrills: [
      {
        cornerId: 't12',
        cornerNumber: 12,
        cornerName: 'Porsche Curves',
        timeLostSec: 0.2,
        phase: 'exit',
        actionDrill: 'Unwind steering earlier on exit.',
      },
    ],
  } as unknown as DriverSkillMetrics;

  const g0 = buildTodayGoal({ profile, skillMetrics, frame, goalVariant: 0 });
  assert.ok(g0.title.includes('T12 Porsche Curves'));

  const g1 = buildTodayGoal({ profile, skillMetrics, frame, goalVariant: 1 });
  assert.equal(g1.id, 'trail-brake-80');
  assert.equal(g1.progressLabel, '72/80');
  assert.equal(g1.completed, false);

  const g2 = buildTodayGoal({ profile, skillMetrics, frame, goalVariant: 2 });
  assert.equal(g2.id, 'clean-laps-3');
  assert.equal(g2.progressLabel, '2/3 laps');
});

test('buildSupportDiagnosticsReport omits secrets and formats sim/audio status cleanly', () => {
  const report = buildSupportDiagnosticsReport({
    externalStreamActive: false,
    isLiveRunning: false,
    settings: {
      voiceEnabled: true,
      radioProtocol: 'endurance_calm',
      preCornerCuesEnabled: false,
    } as CoachSettings,
    audioUnlocked: false,
    trackName: 'Le Mans',
    carName: 'Porsche 963 LMDh',
    viewport: '1440x900',
    userAgent: 'TestAgent/1.0',
  });
  assert.ok(report.includes('Mode: Standby'));
  assert.ok(report.includes('Le Mans / Porsche 963 LMDh'));
  assert.ok(report.includes('Protocol: endurance_calm'));
  assert.ok(!report.toLowerCase().includes('apikey'));
});

test('buildCompanionHudUrl constructs a clean chromeless Drive HUD URL', () => {
  const url = buildCompanionHudUrl('https://apex.example/', 'lemans', '963');
  assert.equal(url, 'https://apex.example/?view=cockpit&overlay=1&track=lemans&car=963');
});
