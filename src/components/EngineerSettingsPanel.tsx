import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { CoachFocusMode, CoachSettings, PitRaceMode, RadioProtocol } from '../types/telemetry';
import {
  createCustomPresetFromFactory,
  createCustomPresetFromSettings,
  detectSettingsConflicts,
  extractPresetPatch,
  FACTORY_ENGINEER_PRESETS,
  getEnabledModulesForPatch,
  getModuleFocusConflictReason,
  matchesPresetExact,
  RADIO_MODULE_CATALOG,
  RADIO_MODULE_CATEGORY_LABELS,
  RADIO_PROTOCOL_META,
  setModuleCategoryInPatch,
  type CustomEngineerPreset,
  type RadioModuleCategory,
  type RadioModuleKey,
} from '../engine/engineerPresets';
import { VOICE_PROFILE_DEFS } from '../engine/lmuKnowledge';

export type EngineerSettingsSection = 'profiles' | 'voice' | 'frequency' | 'all';

interface EngineerSettingsPanelProps {
  settings: CoachSettings;
  onUpdateSettings: (patch: Partial<CoachSettings>) => void;
  onTestCallout: () => void;
  onResetDefaults?: () => void;
  section?: EngineerSettingsSection;
}

const PRESETS_STORAGE_KEY = 'apex-engineer-presets';

function loadStoredCustomPresets(): CustomEngineerPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomEngineerPreset[]) : [];
  } catch {
    return [];
  }
}

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
  testId?: string;
}

function ToggleSwitch({ checked, onChange, ariaLabel, testId }: ToggleSwitchProps) {
  return (
    <span className="relative inline-flex h-5 w-9 shrink-0 items-center">
      <input
        type="checkbox"
        data-testid={testId}
        aria-label={ariaLabel}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className="h-5 w-9 rounded-full border border-white/[0.12] bg-slate-800 transition-colors peer-checked:border-cyan-400/60 peer-checked:bg-cyan-500 peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-400/70 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#0F131C]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-0.5 h-4 w-4 rounded-full bg-slate-300 shadow-sm transition-transform peer-checked:translate-x-4 peer-checked:bg-white"
      />
    </span>
  );
}

const SECTION_HEADERS: Record<EngineerSettingsSection, { title: string; subtitle: string }> = {
  profiles: {
    title: 'Coaching & Alerts',
    subtitle: 'Pick a preset or choose which callouts your engineer speaks.',
  },
  voice: {
    title: 'Voice & Audio',
    subtitle: 'Configure microphone coaching voice, volume, and speaking style.',
  },
  frequency: {
    title: 'Pacing',
    subtitle: 'Control how often non-urgent callouts interrupt your driving.',
  },
  all: {
    title: 'Engineer Settings',
    subtitle: 'Changes apply right away.',
  },
};

export function EngineerSettingsPanel({
  settings,
  onUpdateSettings,
  onTestCallout,
  onResetDefaults,
  section = 'all',
}: EngineerSettingsPanelProps) {
  const [customPresets, setCustomPresets] = useState<CustomEngineerPreset[]>(loadStoredCustomPresets);
  const [newPresetName, setNewPresetName] = useState('');
  const [showSaveBar, setShowSaveBar] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [lastCustomPresetId, setLastCustomPresetId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(customPresets));
    } catch {
      // ignore storage quota errors
    }
  }, [customPresets]);

  const editingPreset = useMemo(
    () => customPresets.find((p) => p.id === editingPresetId) ?? null,
    [customPresets, editingPresetId]
  );

  const activeFactoryPreset = useMemo(
    () => FACTORY_ENGINEER_PRESETS.find((p) => matchesPresetExact(settings, p.patch)) ?? null,
    [settings]
  );

  const activeCustomPreset = useMemo(
    () => customPresets.find((p) => matchesPresetExact(settings, p.patch)) ?? null,
    [customPresets, settings]
  );

  const trackedCustomPreset = useMemo(
    () =>
      activeCustomPreset ??
      customPresets.find((p) => p.id === lastCustomPresetId) ??
      null,
    [activeCustomPreset, customPresets, lastCustomPresetId]
  );

  const hasUnsavedCustomPresetChanges =
    editingPreset === null &&
    trackedCustomPreset !== null &&
    !matchesPresetExact(settings, trackedCustomPreset.patch);

  const conflicts = useMemo(() => detectSettingsConflicts(settings), [settings]);

  const handleSaveCurrentAsPreset = () => {
    const name = newPresetName.trim();
    if (!name) return;
    const created = createCustomPresetFromSettings(
      name,
      settings,
      customPresets.map((p) => p.name)
    );
    setCustomPresets((prev) => [...prev, created]);
    setNewPresetName('');
    setShowSaveBar(false);
    setEditingPresetId(created.id);
    setLastCustomPresetId(created.id);
  };

  const handleCopyFactoryAndEdit = (factory: (typeof FACTORY_ENGINEER_PRESETS)[number]) => {
    const created = createCustomPresetFromFactory(
      factory,
      customPresets.map((p) => p.name)
    );
    setCustomPresets((prev) => [...prev, created]);
    setEditingPresetId(created.id);
    setLastCustomPresetId(created.id);
    onUpdateSettings(created.patch);
  };

  const handleDuplicateCustomPreset = (preset: CustomEngineerPreset) => {
    const created = createCustomPresetFromSettings(
      `${preset.name} Copy`,
      { ...settings, ...preset.patch },
      customPresets.map((p) => p.name)
    );
    setCustomPresets((prev) => [...prev, created]);
    setEditingPresetId(created.id);
    setLastCustomPresetId(created.id);
    onUpdateSettings(created.patch);
  };

  const handleDeleteCustomPreset = (id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
    if (editingPresetId === id) setEditingPresetId(null);
    if (lastCustomPresetId === id) setLastCustomPresetId(null);
  };

  const updateEditingPresetPatch = (
    presetId: string,
    nextPatchOrUpdater:
      | Partial<CoachSettings>
      | ((prevPatch: Partial<CoachSettings>) => Partial<CoachSettings>)
  ) => {
    const target = customPresets.find((p) => p.id === presetId);
    if (!target) return;
    const nextPatch =
      typeof nextPatchOrUpdater === 'function'
        ? nextPatchOrUpdater(target.patch)
        : { ...target.patch, ...nextPatchOrUpdater };
    setCustomPresets((prev) =>
      prev.map((p) => (p.id === presetId ? { ...p, patch: nextPatch } : p))
    );
    setLastCustomPresetId(presetId);
    onUpdateSettings(nextPatch);
  };

  const applySettingPatch = (patch: Partial<CoachSettings>) => {
    if (editingPreset) {
      const nextPatch = { ...editingPreset.patch, ...patch };
      setCustomPresets((prev) =>
        prev.map((p) => (p.id === editingPreset.id ? { ...p, patch: nextPatch } : p))
      );
    }
    onUpdateSettings(patch);
  };

  const updateEditingPresetName = (presetId: string, nextName: string) => {
    setCustomPresets((prev) =>
      prev.map((p) => (p.id === presetId ? { ...p, name: nextName } : p))
    );
  };

  const speakGap = settings.minSpeakIntervalSec ?? 5;
  const volumePct = Math.round((settings.voiceVolume ?? 0.95) * 100);
  const urgentInterruptsOn = settings.urgentInterruptsRadio ?? true;
  const activeProtocol: RadioProtocol = settings.radioProtocol ?? 'coaching_detail';
  const fuelTarget = settings.fuelTargetLitersPerLap ?? 0;

  const speakFrequencyHint =
    speakGap <= 3
      ? 'Very frequent — active coaching'
      : speakGap <= 8
        ? 'Balanced — normal pit radio'
        : speakGap <= 16
          ? 'Calm — fewer interruptions'
          : 'Quiet — rare updates only';

  const categories: RadioModuleCategory[] = [
    'pit_wall',
    'car_electronics',
    'traffic_safety',
    'driving_coach',
  ];

  const isModuleOn = (key: RadioModuleKey): boolean => Boolean(settings[key]);

  const activePresetLabel = activeCustomPreset
    ? activeCustomPreset.name
    : activeFactoryPreset
      ? activeFactoryPreset.label
      : hasUnsavedCustomPresetChanges && trackedCustomPreset
        ? `${trackedCustomPreset.name} (modified)`
        : 'Custom';

  const headerInfo = SECTION_HEADERS[section];

  return (
    <div className="space-y-8" data-testid="engineer-settings-panel">
      {/* Single clean header row */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-5 sm:pr-12">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-slate-100">
            {headerInfo.title}
          </h2>
          <p className="mt-1 text-[13px] text-slate-400">
            {headerInfo.subtitle}
            {section === 'profiles' && (
              <>
                {' '}
                <span className="text-slate-500">·</span>{' '}
                <span className="text-slate-300">{activePresetLabel}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasUnsavedCustomPresetChanges && trackedCustomPreset && (
            <button
              type="button"
              onClick={() =>
                updateEditingPresetPatch(trackedCustomPreset.id, extractPresetPatch(settings))
              }
              data-testid="sync-active-preset-btn"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save to {trackedCustomPreset.name}</span>
            </button>
          )}
          {onResetDefaults && (
            <button
              type="button"
              onClick={() => {
                setEditingPresetId(null);
                setLastCustomPresetId(null);
                onResetDefaults();
              }}
              data-testid="reset-engineer-settings-btn"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.05] hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            onClick={onTestCallout}
            data-testid="test-engineer-voice-btn"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Test Voice</span>
          </button>
        </div>
      </div>

      {/* Interaction notice only when a real conflict exists */}
      {conflicts.length > 0 && (
        <div
          data-testid="settings-conflicts-banner"
          className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-4 py-3"
        >
          <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{conflicts.length === 1 ? 'Setting conflict' : `${conflicts.length} setting conflicts`}</span>
          </div>
          {conflicts.map((conflict) => (
            <div
              key={conflict.id}
              data-testid={`settings-conflict-${conflict.id}`}
              className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100/90"
            >
              <span>{conflict.message}</span>
              <button
                type="button"
                onClick={() => applySettingPatch(conflict.resolvePatch)}
                data-testid={`fix-conflict-${conflict.id}`}
                className="rounded-md bg-amber-500/20 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/30 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                {conflict.fixLabel}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Section: Coaching & Alerts */}
      {(section === 'profiles' || section === 'all') && (
        <div className="space-y-8" data-testid="settings-profiles-section">
          {/* 1. Presets */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Presets</h3>
              <button
                type="button"
                onClick={() => setShowSaveBar((v) => !v)}
                data-testid="new-custom-preset-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-white/[0.05] hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showSaveBar ? 'Cancel' : 'Save as custom'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {FACTORY_ENGINEER_PRESETS.map((preset) => {
                const active = !editingPreset && matchesPresetExact(settings, preset.patch);
                const moduleCount = getEnabledModulesForPatch(preset.patch).length;
                return (
                  <div
                    key={preset.id}
                    data-testid={`factory-preset-${preset.id}`}
                    className={`group relative rounded-lg border px-3.5 py-3 transition-colors ${
                      active
                        ? 'border-cyan-400/60 bg-cyan-500/10'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.15] hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setLastCustomPresetId(null);
                        setEditingPresetId(null);
                        onUpdateSettings(preset.patch);
                      }}
                      className="w-full pr-6 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-slate-100">
                          {preset.label}
                        </span>
                        {active && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-300">
                            <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Active</span>
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">
                        {preset.hint}
                      </p>
                      <div className="mt-2 text-[11px] text-slate-500 tabular-nums">
                        {moduleCount} calls · {preset.patch.minSpeakIntervalSec}s gap
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyFactoryAndEdit(preset)}
                      data-testid={`preset-copy-${preset.id}-btn`}
                      title="Copy & customize this preset"
                      aria-label={`Copy and edit ${preset.label}`}
                      className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-slate-500 hover:bg-white/[0.06] hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      <span className="hidden group-hover:inline">Copy</span>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Save-as-custom inline bar (hidden until requested) */}
            {showSaveBar && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveCurrentAsPreset();
                    if (e.key === 'Escape') setShowSaveBar(false);
                  }}
                  placeholder="Profile name (e.g. GT3 Spa Endurance)"
                  aria-label="New profile name"
                  autoFocus
                  className="h-9 min-w-[220px] flex-1 rounded-lg border border-white/[0.1] bg-[#090C12] px-3 text-[13px] text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveCurrentAsPreset}
                  data-testid="save-current-as-preset-btn"
                  className="h-9 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Save Profile
                </button>
              </div>
            )}

            {/* Saved custom profiles (only shown when at least one exists) */}
            {customPresets.length > 0 && (
              <div className="pt-2">
                <div className="mb-2 text-xs font-medium text-slate-400">
                  Saved profiles ({customPresets.length})
                </div>
                <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
                  {customPresets.map((preset) => {
                    const active = matchesPresetExact(settings, preset.patch);
                    const isEditing = editingPresetId === preset.id;
                    const enabledCount = getEnabledModulesForPatch(preset.patch).length;
                    const protoLabel =
                      RADIO_PROTOCOL_META[preset.patch.radioProtocol ?? 'coaching_detail'].label;

                    return (
                      <div
                        key={preset.id}
                        data-testid={`custom-preset-row-${preset.id}`}
                        className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setLastCustomPresetId(preset.id);
                            onUpdateSettings(preset.patch);
                          }}
                          className="flex min-w-0 flex-1 flex-col text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-slate-100">
                              {preset.name}
                            </span>
                            {isEditing ? (
                              <span className="text-[11px] font-medium text-cyan-400">
                                Editing
                              </span>
                            ) : active ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                            {enabledCount}/{RADIO_MODULE_CATALOG.length} alerts · {protoLabel} ·{' '}
                            {preset.patch.minSpeakIntervalSec ?? 5}s gap
                          </div>
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingPresetId(null);
                              } else {
                                setEditingPresetId(preset.id);
                                setLastCustomPresetId(preset.id);
                                onUpdateSettings(preset.patch);
                              }
                            }}
                            data-testid={`edit-custom-preset-${preset.id}-btn`}
                            className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                              isEditing
                                ? 'bg-cyan-500 text-slate-950'
                                : 'text-slate-300 hover:bg-white/[0.06] hover:text-slate-100'
                            }`}
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>{isEditing ? 'Done' : 'Edit'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicateCustomPreset(preset)}
                            aria-label={`Duplicate ${preset.name}`}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomPreset(preset.id)}
                            aria-label={`Delete ${preset.name}`}
                            data-testid={`delete-custom-preset-${preset.id}-btn`}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Active Custom Profile Edit Banner */}
          {editingPreset && (
            <div
              data-testid="preset-inline-editor"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cyan-500/35 bg-cyan-500/8 px-4 py-3"
            >
              <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2.5">
                <span className="text-xs font-medium text-cyan-300 shrink-0">
                  Editing profile:
                </span>
                <input
                  value={editingPreset.name}
                  onChange={(e) => updateEditingPresetName(editingPreset.id, e.target.value)}
                  aria-label="Editing profile name"
                  data-testid="editing-preset-name-input"
                  className="h-8 min-w-[180px] flex-1 rounded-md border border-white/[0.1] bg-[#090C12] px-2.5 text-xs font-medium text-slate-100 focus:border-cyan-400/60 focus:outline-none"
                />
                <span className="text-xs text-slate-400">
                  Auto-saves as you toggle switches below.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEditingPresetId(null)}
                data-testid="close-preset-editor-btn"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Done Editing</span>
              </button>
            </div>
          )}

          {/* 2. Radio Alert Switches — flat hairline-divided rows, no nested boxes */}
          <section
            data-testid="settings-alerts-section"
            className="space-y-6 border-t border-white/[0.06] pt-6"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                {editingPreset ? `Alerts for "${editingPreset.name}"` : 'Radio Alerts'}
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Turn individual callouts on or off.
              </p>
            </div>

            {categories.map((cat) => {
              const catMods = RADIO_MODULE_CATALOG.filter((m) => m.category === cat);
              const enabledCount = catMods.filter((m) => isModuleOn(m.key)).length;
              return (
                <div key={cat} className="space-y-1">
                  <div className="flex items-center justify-between pb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-200">
                        {RADIO_MODULE_CATEGORY_LABELS[cat]}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {enabledCount}/{catMods.length}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px]">
                      <button
                        type="button"
                        onClick={() => applySettingPatch(setModuleCategoryInPatch(settings, cat, true))}
                        className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                      >
                        All on
                      </button>
                      <button
                        type="button"
                        onClick={() => applySettingPatch(setModuleCategoryInPatch(settings, cat, false))}
                        className="text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                      >
                        All off
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 border-t border-white/[0.06] sm:grid-cols-2 sm:gap-x-8">
                    {catMods.map((mod) => {
                      const checked = isModuleOn(mod.key);
                      const focusPauseReason = checked
                        ? getModuleFocusConflictReason(mod.key, settings.focusMode ?? 'all')
                        : null;
                      return (
                        <label
                          key={mod.key}
                          className="flex items-center justify-between gap-4 border-b border-white/[0.05] py-3 cursor-pointer hover:bg-white/[0.015] transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-[13px] font-medium text-slate-100">
                                {mod.label}
                              </span>
                              {focusPauseReason && (
                                <span
                                  data-testid={`alert-paused-${mod.key}`}
                                  className="text-[11px] font-medium text-amber-300"
                                >
                                  · {focusPauseReason}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500 leading-snug">
                              {mod.description}
                            </p>
                          </div>
                          <ToggleSwitch
                            checked={checked}
                            onChange={(next) => applySettingPatch({ [mod.key]: next })}
                            ariaLabel={`Enable ${mod.label}`}
                            testId={`alert-toggle-${mod.key}`}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>

          {/* 3. Pit Stop & Thresholds */}
          <section className="space-y-4 border-t border-white/[0.06] pt-6">
            <h3 className="text-sm font-semibold text-slate-100">Pit Stop &amp; Thresholds</h3>

            <div className="grid grid-cols-1 border-t border-white/[0.06] sm:grid-cols-2 sm:gap-x-8">
              <label className="flex items-center justify-between gap-4 border-b border-white/[0.05] py-3 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-slate-100">
                    Auto-Select Best Pit Tires
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Recommends Keep, Fronts, or full set by race length and weather.
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.autoSelectPitTires ?? true}
                  onChange={(next) => applySettingPatch({ autoSelectPitTires: next })}
                  ariaLabel="Auto-Select Best Pit Tires"
                  testId="settings-auto-pit-tires"
                />
              </label>

              <label className="flex items-center justify-between gap-4 border-b border-white/[0.05] py-3 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-slate-100">
                    Preselect Tires in LMU MFD
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Sends tire &amp; repair choices to Le Mans Ultimate automatically.
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.preselectPitTiresInLmu ?? false}
                  onChange={(next) => applySettingPatch({ preselectPitTiresInLmu: next })}
                  ariaLabel="Preselect Tires in LMU Pit MFD"
                  testId="settings-preselect-lmu-tires"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-5 pt-2 sm:grid-cols-2">
              <div>
                <label htmlFor="settings-pit-race-mode" className="block text-xs font-medium text-slate-300">
                  Race Format
                </label>
                <select
                  id="settings-pit-race-mode"
                  data-testid="settings-pit-race-mode"
                  value={settings.pitRaceMode ?? 'auto'}
                  onChange={(e) =>
                    applySettingPatch({ pitRaceMode: e.target.value as PitRaceMode })
                  }
                  className="mt-1.5 h-9 w-full rounded-lg border border-white/[0.1] bg-[#090C12] px-3 text-[13px] text-slate-100 focus:border-cyan-400/60 focus:outline-none"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="short_online">Short Online (15–25m)</option>
                  <option value="standard_online">Standard Race (40–60m)</option>
                  <option value="endurance">Endurance (2h+)</option>
                  <option value="practice_quali">Practice / Qualifying</option>
                </select>
              </div>

              <div>
                <label htmlFor="autonomy-mode-select" className="block text-xs font-medium text-slate-300">
                  Setup Changes
                </label>
                <select
                  id="autonomy-mode-select"
                  value={settings.autonomyMode}
                  onChange={(e) =>
                    applySettingPatch({
                      autonomyMode: e.target.value as CoachSettings['autonomyMode'],
                    })
                  }
                  className="mt-1.5 h-9 w-full rounded-lg border border-white/[0.1] bg-[#090C12] px-3 text-[13px] text-slate-100 focus:border-cyan-400/60 focus:outline-none"
                >
                  <option value="advise">Advise only (radio calls)</option>
                  <option value="hands_on">Auto-apply in-app TC / ABS / Bias</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="late-brake-threshold" className="font-medium text-slate-300">
                    Late Braking Threshold
                  </label>
                  <span className="font-mono text-cyan-400 tabular-nums">
                    {settings.lateBrakeThresholdMeters}m
                  </span>
                </div>
                <input
                  id="late-brake-threshold"
                  type="range"
                  min={5}
                  max={25}
                  step={1}
                  value={settings.lateBrakeThresholdMeters}
                  onChange={(e) =>
                    applySettingPatch({ lateBrakeThresholdMeters: Number(e.target.value) })
                  }
                  className="mt-3 h-1.5 w-full accent-cyan-500 cursor-pointer"
                />
                {settings.focusMode !== 'all' && settings.focusMode !== 'braking' && (
                  <p className="mt-1.5 text-[11px] text-amber-300">
                    Paused while Pacing focus skips braking.
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="fuel-target-input" className="font-medium text-slate-300">
                    Fuel Target (L/lap)
                  </label>
                  <span className="font-mono text-cyan-400 tabular-nums">
                    {fuelTarget > 0 ? `${fuelTarget.toFixed(1)} L` : 'Auto'}
                  </span>
                </div>
                <input
                  id="fuel-target-input"
                  type="range"
                  min={0}
                  max={7.5}
                  step={0.1}
                  value={fuelTarget}
                  onChange={(e) =>
                    applySettingPatch({ fuelTargetLitersPerLap: Number(e.target.value) })
                  }
                  className="mt-3 h-1.5 w-full accent-cyan-500 cursor-pointer"
                />
                {!settings.pitWindowCountdownEnabled && !settings.fuelSaveCallsEnabled && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Requires Pit Window or Lift &amp; Coast alert above.
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Section: Voice & Audio */}
      {(section === 'voice' || section === 'all') && (
        <div
          className={`space-y-6 ${section === 'all' ? 'border-t border-white/[0.06] pt-6' : ''}`}
          data-testid="settings-voice-section"
        >
          <div className="divide-y divide-white/[0.05] border-y border-white/[0.06]">
            <label className="flex items-center justify-between gap-4 py-3.5 cursor-pointer">
              <div>
                <div className="text-[13px] font-medium text-slate-100">Spoken Pit Radio</div>
                <p className="mt-0.5 text-xs text-slate-500">Speak coaching callouts aloud.</p>
              </div>
              <ToggleSwitch
                checked={settings.voiceEnabled}
                onChange={(next) => applySettingPatch({ voiceEnabled: next })}
                ariaLabel="Enable spoken pit radio"
              />
            </label>

            <label
              className={`flex items-center justify-between gap-4 py-3.5 cursor-pointer ${
                !settings.voiceEnabled ? 'opacity-50' : ''
              }`}
            >
              <div>
                <div className="text-[13px] font-medium text-slate-100">Gemini HD Voice</div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {settings.useGeminiTts
                    ? 'Natural cloud voice active'
                    : 'Off — using local browser speech'}
                </p>
              </div>
              <ToggleSwitch
                checked={settings.useGeminiTts}
                onChange={(next) => applySettingPatch({ useGeminiTts: next })}
                ariaLabel="Enable Gemini HD voice"
              />
            </label>

            <label
              className={`flex items-center justify-between gap-4 py-3.5 cursor-pointer ${
                !settings.voiceEnabled ? 'opacity-50' : ''
              }`}
            >
              <div>
                <div className="text-[13px] font-medium text-slate-100">Radio Squelch Beeps</div>
                <p className="mt-0.5 text-xs text-slate-500">Subtle open/close beep around radio calls.</p>
              </div>
              <ToggleSwitch
                checked={settings.radioSquelchFx}
                onChange={(next) => applySettingPatch({ radioSquelchFx: next })}
                ariaLabel="Enable radio squelch beeps"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
            <div>
              <label htmlFor="engineer-voice-select" className="block text-xs font-medium text-slate-300">
                Voice Persona
              </label>
              <select
                id="engineer-voice-select"
                value={settings.geminiVoiceName}
                onChange={(e) =>
                  applySettingPatch({
                    geminiVoiceName: e.target.value as CoachSettings['geminiVoiceName'],
                  })
                }
                className="mt-2 h-9 w-full rounded-lg border border-white/[0.1] bg-[#090C12] px-3 text-[13px] text-slate-100 focus:border-cyan-400/60 focus:outline-none"
              >
                <option value="Fenrir">Fenrir (Authoritative)</option>
                <option value="Charon">Charon (Deep Tactical)</option>
                <option value="Kore">Kore (Clear &amp; Calm)</option>
                <option value="Puck">Puck (Energetic)</option>
                <option value="Zephyr">Zephyr (Balanced)</option>
              </select>
            </div>

            <div className={!settings.voiceEnabled ? 'opacity-50' : ''}>
              <div className="flex justify-between text-xs">
                <label htmlFor="speech-rate-slider" className="font-medium text-slate-300">
                  Speech Speed
                </label>
                <span className="font-mono text-cyan-400 tabular-nums">
                  {settings.speechRate.toFixed(2)}x
                </span>
              </div>
              <input
                id="speech-rate-slider"
                data-testid="speech-rate-slider"
                type="range"
                min={0.8}
                max={1.3}
                step={0.02}
                value={settings.speechRate}
                onChange={(e) => applySettingPatch({ speechRate: Number(e.target.value) })}
                className="mt-4 h-1.5 w-full accent-cyan-500 cursor-pointer"
              />
            </div>

            <div className={!settings.voiceEnabled ? 'opacity-50' : ''}>
              <div className="flex justify-between text-xs">
                <label htmlFor="voice-volume-slider" className="font-medium text-slate-300">
                  Volume
                </label>
                <span className="font-mono text-cyan-400 tabular-nums">{volumePct}%</span>
              </div>
              <input
                id="voice-volume-slider"
                data-testid="voice-volume-slider"
                type="range"
                min={20}
                max={100}
                step={5}
                value={volumePct}
                onChange={(e) => applySettingPatch({ voiceVolume: Number(e.target.value) / 100 })}
                className="mt-4 h-1.5 w-full accent-cyan-500 cursor-pointer"
              />
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <h3 className="text-sm font-semibold text-slate-100">Speaking Style</h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="group" aria-label="Voice profile">
              {(['pro_terse', 'endurance_calm', 'coaching_detail'] as RadioProtocol[]).map((modeId) => {
                const def = VOICE_PROFILE_DEFS[modeId];
                const isActive = activeProtocol === modeId;
                return (
                  <button
                    key={modeId}
                    type="button"
                    data-testid={`voice-profile-${modeId}`}
                    aria-pressed={isActive}
                    onClick={() => applySettingPatch({ radioProtocol: modeId })}
                    className={`rounded-lg border px-3.5 py-3 text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'border-cyan-400/60 bg-cyan-500/10'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.15] hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-slate-100">{def.label}</span>
                      {isActive && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-cyan-400" aria-hidden="true" />
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">{def.hint}</p>
                    <div className="mt-2 text-[11px] text-slate-500">{def.maxWordsGuide}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Section: Pacing */}
      {(section === 'frequency' || section === 'all') && (
        <div
          data-testid="settings-frequency-section"
          className={`space-y-6 ${section === 'all' ? 'border-t border-white/[0.06] pt-6' : ''}`}
        >
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <label htmlFor="verbosity-select" className="block text-xs font-medium text-slate-300">
                Extra Commentary
              </label>
              <select
                id="verbosity-select"
                data-testid="verbosity-select"
                value={settings.verbosity}
                onChange={(e) =>
                  applySettingPatch({
                    verbosity: e.target.value as CoachSettings['verbosity'],
                  })
                }
                className="mt-2 h-9 w-full rounded-lg border border-white/[0.1] bg-[#090C12] px-3 text-[13px] text-slate-100 focus:border-cyan-400/60 focus:outline-none"
              >
                <option value="minimal">Enabled alerts only</option>
                <option value="balanced">Alerts + tire window updates</option>
                <option value="detailed">Alerts + window &amp; corner tips</option>
              </select>
              <p className="mt-1.5 text-xs text-slate-500">
                Adds optional tips without disabling your selected alerts.
              </p>
            </div>

            <div>
              <label htmlFor="focus-mode-select" className="block text-xs font-medium text-slate-300">
                Coaching Focus
              </label>
              <select
                id="focus-mode-select"
                data-testid="focus-mode-select"
                value={settings.focusMode}
                onChange={(e) =>
                  applySettingPatch({
                    focusMode: e.target.value as CoachFocusMode,
                  })
                }
                className="mt-2 h-9 w-full rounded-lg border border-white/[0.1] bg-[#090C12] px-3 text-[13px] text-slate-100 focus:border-cyan-400/60 focus:outline-none"
              >
                <option value="all">All areas (braking, apex &amp; exit)</option>
                <option value="braking">Braking &amp; lockups only</option>
                <option value="apex_line">Racing line &amp; apex speed</option>
                <option value="throttle_exit">Throttle &amp; exit traction</option>
              </select>
              <p className="mt-1.5 text-xs text-slate-500">
                Safety, flags, fuel, and tire alerts always stay active.
              </p>
            </div>
          </div>

          <div className="space-y-2 border-t border-white/[0.06] pt-6">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="speak-interval-slider" className="font-medium text-slate-300">
                Minimum Gap Between Non-Urgent Calls
              </label>
              <span className="font-mono text-cyan-400 tabular-nums" data-testid="speak-interval-value">
                {speakGap}s
              </span>
            </div>
            <input
              id="speak-interval-slider"
              data-testid="speak-interval-slider"
              type="range"
              min={2}
              max={30}
              step={1}
              value={speakGap}
              onChange={(e) => applySettingPatch({ minSpeakIntervalSec: Number(e.target.value) })}
              className="h-1.5 w-full accent-cyan-500 cursor-pointer"
            />
            <p className="text-xs text-slate-500">{speakFrequencyHint}</p>
          </div>

          <label className="flex items-center justify-between gap-4 border-t border-white/[0.06] pt-5 cursor-pointer">
            <div>
              <div className="text-[13px] font-medium text-slate-100">
                Urgent Warnings Interrupt Quiet Gap
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Crashes, lockups, critical fuel, and spotter calls speak immediately.
              </p>
            </div>
            <ToggleSwitch
              checked={urgentInterruptsOn}
              onChange={(next) => applySettingPatch({ urgentInterruptsRadio: next })}
              ariaLabel="Urgent warnings interrupt quiet interval"
            />
          </label>

          <div className="space-y-4 border-t border-white/[0.06] pt-5" data-testid="settings-hud-overlay-block">
            <div className="text-xs font-semibold text-slate-300">HUD &amp; Overlay Behavior</div>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-[13px] font-medium text-slate-100">
                  Auto Pit Mode Banner
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Automatically highlight pit action &amp; speed limiter in pit lane. Turn off to lock your view.
                </p>
              </div>
              <ToggleSwitch
                checked={settings.autoPitModeEnabled ?? true}
                onChange={(next) => applySettingPatch({ autoPitModeEnabled: next })}
                ariaLabel="Toggle auto pit mode banner"
                testId="toggle-auto-pit-mode"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-[13px] font-medium text-slate-100">
                  VR Minimal Audio Mode
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Shorten routine coaching into concise spotter-style cues for VR headsets.
                </p>
              </div>
              <ToggleSwitch
                checked={settings.vrMinimalAudio ?? false}
                onChange={(next) => applySettingPatch({ vrMinimalAudio: next })}
                ariaLabel="Toggle VR minimal audio mode"
                testId="toggle-vr-minimal-audio"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-medium text-slate-100">HUD Refresh Rate</div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Lower Hz reduces frame-pacing overhead during overlays.
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-[#090C12] p-0.5 text-xs" role="group" aria-label="HUD refresh rate">
                {([15, 30, 60] as const).map((hz) => (
                  <button
                    key={hz}
                    type="button"
                    data-testid={`hud-hz-${hz}`}
                    onClick={() => applySettingPatch({ hudRefreshHz: hz })}
                    className={`rounded-md px-2.5 py-1 font-mono cursor-pointer transition-colors ${
                      (settings.hudRefreshHz ?? 30) === hz
                        ? 'bg-cyan-500/20 text-cyan-200 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {hz} Hz
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
