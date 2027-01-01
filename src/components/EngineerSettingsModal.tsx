import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  CarProfile,
  CoachSettings,
  HardwareInputMapping,
  HardwareInputState,
  SimConnectionStatus,
  SimGameId,
  TrackProfile,
} from '../types/telemetry';
import type { AutoDetectedSession } from '../engine/autoDetect';
import type { SessionPhaseOverride } from '../engine/sessionPhase';
import type { SimScenarioFault } from '../engine/telemetrySimulator';
import { EngineerSettingsPanel, type EngineerSettingsSection } from './EngineerSettingsPanel';
import { SimBridgeView } from './SimBridgeView';

export type EngineerSettingsModalSection = Exclude<EngineerSettingsSection, 'all'> | 'sim_bridge';

interface SimBridgeModalProps {
  selectedSim: SimGameId;
  track: TrackProfile;
  car: CarProfile;
  wsConnected: boolean;
  externalStreamActive: boolean;
  simStatus: SimConnectionStatus;
  autoDetectEnabled: boolean;
  detectedSession: AutoDetectedSession | null;
  hardwareState: HardwareInputState;
  hardwareMapping: HardwareInputMapping;
  hardwareDriveEnabled: boolean;
  keyboardDriveEnabled: boolean;
  activeFault: SimScenarioFault;
  sessionPhaseOverride: SessionPhaseOverride;
  onToggleAutoDetect: () => void;
  onToggleHardwareDrive: () => void;
  onToggleKeyboardDrive: () => void;
  onUpdateHardwareMapping: (patch: Partial<HardwareInputMapping>) => void;
  onCalibrateHardwareRest: () => void;
  onResetSettings: () => void;
  onTriggerFault: (fault: SimScenarioFault) => void;
  onManualPedalOverride: (brake: number | null, throttle: number | null) => void;
  onChangeSessionPhaseOverride: (mode: SessionPhaseOverride) => void;
  desktopBundleAvailable?: boolean;
}

interface EngineerSettingsModalProps {
  isOpen: boolean;
  initialSection?: EngineerSettingsModalSection;
  onClose: () => void;
  settings: CoachSettings;
  onUpdateSettings: (patch: Partial<CoachSettings>) => void;
  onTestCallout: () => void;
  onResetDefaults: () => void;
  simBridgeProps?: SimBridgeModalProps;
}

const MODAL_SECTIONS: Array<{
  id: EngineerSettingsModalSection;
  label: string;
  hint: string;
}> = [
  { id: 'profiles', label: 'Coaching & Alerts', hint: 'Presets & radio cues' },
  { id: 'voice', label: 'Voice & Audio', hint: 'Mic, speaker & style' },
  { id: 'frequency', label: 'Pacing', hint: 'Callout timing & focus' },
  { id: 'sim_bridge', label: 'Connect Sim', hint: 'Game link & pedals' },
];

export function EngineerSettingsModal({
  isOpen,
  initialSection = 'profiles',
  onClose,
  settings,
  onUpdateSettings,
  onTestCallout,
  onResetDefaults,
  simBridgeProps,
}: EngineerSettingsModalProps) {
  const [activeSection, setActiveSection] = useState<EngineerSettingsModalSection>(initialSection);

  useEffect(() => {
    if (isOpen) {
      setActiveSection(initialSection);
    }
  }, [isOpen, initialSection]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isSimBridge = activeSection === 'sim_bridge';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Race Engineer Settings & Sim Bridge"
      data-testid="engineer-settings-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-xl border border-white/[0.09] bg-[#0F131C] shadow-2xl sm:max-h-[88vh] sm:flex-row ${
          isSimBridge ? 'max-w-6xl' : 'max-w-5xl'
        }`}
      >
        <aside className="flex shrink-0 flex-col border-b border-white/[0.06] bg-[#090C12] px-3 py-3 pr-12 sm:w-56 sm:border-b-0 sm:border-r sm:p-4">
          <div className="hidden px-2.5 pb-4 pt-1 text-sm font-semibold tracking-tight text-slate-100 sm:block">
            Settings
          </div>
          <nav
            className="flex flex-row gap-1 overflow-x-auto sm:flex-col sm:overflow-visible"
            aria-label="Settings sections"
          >
            {MODAL_SECTIONS.map((sec) => {
              if (sec.id === 'sim_bridge' && !simBridgeProps) return null;
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  data-testid={`settings-tab-${sec.id}`}
                  className={`shrink-0 rounded-lg px-3 py-2 text-left transition-colors cursor-pointer sm:py-2.5 ${
                    active
                      ? 'bg-cyan-500/12 text-cyan-300'
                      : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                  }`}
                >
                  <div className={`text-[13px] font-medium whitespace-nowrap ${active ? 'text-cyan-200' : 'text-slate-200'}`}>
                    {sec.label}
                  </div>
                  <div className="mt-0.5 hidden text-[11px] text-slate-500 sm:block">{sec.hint}</div>
                </button>
              );
            })}
          </nav>
        </aside>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          data-testid="close-settings-modal-btn"
          className="absolute right-3 top-3 z-20 rounded-lg p-2 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer sm:right-6 sm:top-6"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#0F131C]">
          <div className="overflow-y-auto px-5 pt-5 pb-10 sm:px-8 sm:pt-7 sm:pb-12">
            {isSimBridge && simBridgeProps ? (
              <SimBridgeView
                selectedSim={simBridgeProps.selectedSim}
                track={simBridgeProps.track}
                car={simBridgeProps.car}
                settings={settings}
                wsConnected={simBridgeProps.wsConnected}
                externalStreamActive={simBridgeProps.externalStreamActive}
                simStatus={simBridgeProps.simStatus}
                autoDetectEnabled={simBridgeProps.autoDetectEnabled}
                detectedSession={simBridgeProps.detectedSession}
                hardwareState={simBridgeProps.hardwareState}
                hardwareMapping={simBridgeProps.hardwareMapping}
                hardwareDriveEnabled={simBridgeProps.hardwareDriveEnabled}
                keyboardDriveEnabled={simBridgeProps.keyboardDriveEnabled}
                activeFault={simBridgeProps.activeFault}
                sessionPhaseOverride={simBridgeProps.sessionPhaseOverride}
                onToggleAutoDetect={simBridgeProps.onToggleAutoDetect}
                onToggleHardwareDrive={simBridgeProps.onToggleHardwareDrive}
                onToggleKeyboardDrive={simBridgeProps.onToggleKeyboardDrive}
                onUpdateHardwareMapping={simBridgeProps.onUpdateHardwareMapping}
                onCalibrateHardwareRest={simBridgeProps.onCalibrateHardwareRest}
                onUpdateSettings={onUpdateSettings}
                onResetSettings={simBridgeProps.onResetSettings}
                onTestCallout={onTestCallout}
                onOpenSettings={() => setActiveSection('profiles')}
                onTriggerFault={simBridgeProps.onTriggerFault}
                onManualPedalOverride={simBridgeProps.onManualPedalOverride}
                onChangeSessionPhaseOverride={simBridgeProps.onChangeSessionPhaseOverride}
                desktopBundleAvailable={simBridgeProps.desktopBundleAvailable}
              />
            ) : (
              <EngineerSettingsPanel
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                onTestCallout={onTestCallout}
                onResetDefaults={onResetDefaults}
                section={activeSection as Exclude<EngineerSettingsSection, 'all'>}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
