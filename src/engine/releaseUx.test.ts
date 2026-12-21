import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateReadinessChecklist,
  parseImportedDriverProfileJson,
  resolveRigShortcutAction,
} from './releaseUx';
import { createDefaultDriverProfile } from './driverLearning';

test('resolveRigShortcutAction maps cockpit/radio keys and ignores inputs, modifiers, or modals', () => {
  assert.equal(resolveRigShortcutAction({ key: 'd' }), 'view_cockpit');
  assert.equal(resolveRigShortcutAction({ key: 'P' }), 'view_pitwall');
  assert.equal(resolveRigShortcutAction({ key: 't' }), 'view_telemetry');
  assert.equal(resolveRigShortcutAction({ key: 'v' }), 'toggle_live_voice');
  assert.equal(resolveRigShortcutAction({ key: 'm' }), 'toggle_mute');
  assert.equal(resolveRigShortcutAction({ key: 'r' }), 'ask_pit_status');
  assert.equal(resolveRigShortcutAction({ key: '?' }), 'open_quick_guide');

  assert.equal(resolveRigShortcutAction({ key: 'd', ctrlKey: true }), null);
  assert.equal(resolveRigShortcutAction({ key: 'v', metaKey: true }), null);
  assert.equal(resolveRigShortcutAction({ key: 'p', targetTagName: 'INPUT' }), null);
  assert.equal(resolveRigShortcutAction({ key: 't', targetTagName: 'TEXTAREA' }), null);
  assert.equal(resolveRigShortcutAction({ key: 'm', targetTagName: 'SELECT' }), null);
  assert.equal(resolveRigShortcutAction({ key: 'd', targetIsContentEditable: true }), null);
  assert.equal(resolveRigShortcutAction({ key: 'd', hasOpenModal: true }), null);
});

test('evaluateReadinessChecklist accurately counts setup steps across offline, demo, and live sim', () => {
  const offline = evaluateReadinessChecklist({
    wsConnected: false,
    simStatus: {
      gameRunning: false,
      simId: null,
      gameName: null,
      connectionState: 'offline',
      source: 'none',
      telemetryQuality: 'none',
      lastPacketAtMs: null,
      rawTrackName: null,
      rawCarName: null,
    },
    externalStreamActive: false,
    isLiveRunning: false,
    voiceEnabled: true,
    audioUnlocked: false,
  });
  assert.equal(offline.completedCount, 0);

  const demoWithAudio = evaluateReadinessChecklist({
    wsConnected: true,
    simStatus: {
      gameRunning: false,
      simId: 'lmu',
      gameName: 'Le Mans Ultimate',
      connectionState: 'offline',
      source: 'none',
      telemetryQuality: 'none',
      lastPacketAtMs: null,
      rawTrackName: null,
      rawCarName: null,
    },
    externalStreamActive: false,
    isLiveRunning: true,
    voiceEnabled: true,
    audioUnlocked: true,
  });
  assert.equal(demoWithAudio.completedCount, 3);
  assert.equal(demoWithAudio.step2TrackDone, true);
});

test('parseImportedDriverProfileJson validates and restores backed-up driver memory safely', () => {
  const badJson = parseImportedDriverProfileJson('{broken');
  assert.equal(badJson.ok, false);

  const missingHabits = parseImportedDriverProfileJson(JSON.stringify({ driverName: 'Nikos' }));
  assert.equal(missingHabits.ok, false);

  const validSample = createDefaultDriverProfile(false);
  validSample.driverName = 'Nikos GR';
  validSample.habits.lapsAnalyzed = 48;
  validSample.habits.avgDeltaSec = 0.42;
  validSample.habits.observedFuelPerLapLiters = 3.15;

  const parsed = parseImportedDriverProfileJson(JSON.stringify(validSample));
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.profile.driverName, 'Nikos GR');
    assert.equal(parsed.profile.habits.lapsAnalyzed, 48);
    assert.equal(parsed.profile.habits.observedFuelPerLapLiters, 3.15);
    assert.equal(parsed.profile.skillTier, 'competitive');
  }
});
