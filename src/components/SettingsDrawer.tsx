import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  AudioWaveform,
  Cable,
  ChevronDown,
  CornerDownLeft,
  Eraser,
  ExternalLink,
  Gauge,
  Ghost,
  Headphones,
  Info,
  Keyboard,
  Languages,
  Layers,
  Moon,
  Music2,
  Palette,
  Power,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  SpellCheck,
  Sun,
  SunMoon,
  TextCursorInput,
  Timer,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { useI18n } from '../i18n';
import {
  findShortcutConflict,
  formatEventToShortcut,
  type LocalShortcutAction,
  type ShortcutActionId,
} from '../lib/shortcuts';
import type { AppSettings, GrammarLanguageMode } from '../lib/store';
import { openExternalUrl, type AudioDeviceInfo, type ProsodyOptions } from '../lib/tauri';
import { AuthorLogo } from './AuthorLogo';
import { AUTHOR_GITHUB_URL, GitHubMark } from './BrandFooter';
import { GhostSpeakLogo } from './GhostSpeakLogo';
import { LanguageSwitch } from './LanguageSwitch';
import { ShortcutKeySequence } from './ShortcutBadge';
import { ToggleRow } from './ToggleRow';

export type HudTheme = 'dark' | 'light';

export interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  theme: HudTheme;
  onThemeChange: (next: HudTheme) => void;
  settings: AppSettings;
  devices: AudioDeviceInfo[];
  devicesLoading: boolean;
  autostartEnabled: boolean;
  shortcutError: string | null;
  returnFocusRef: RefObject<HTMLElement | null>;
  onSliderDragChange: (dragging: boolean) => void;
  onShortcutRecordingChange: (recording: boolean) => void;
  onUpdateSettings: (patch: Partial<AppSettings>, toastText?: string) => void;
  onUpdateProsody: (patch: Partial<ProsodyOptions>) => void;
  onUpdateShortcut: (shortcut: string) => Promise<boolean>;
  onUpdateLocalShortcut: (action: LocalShortcutAction, shortcut: string) => void;
  onResetShortcuts: () => Promise<boolean>;
  onToggleReturnFocus: () => Promise<void>;
  onToggleAutostart: (enabled: boolean) => Promise<void>;
  onRefreshDevices: () => Promise<void>;
  onTestAudio: () => Promise<void>;
}

interface SettingsCardProps {
  title: string;
  icon: ReactNode;
  headerAction?: ReactNode;
  children: ReactNode;
}

function SettingsCard({ title, icon, headerAction, children }: SettingsCardProps) {
  return (
    <section className="space-y-3.5 rounded-xl border border-studio-border bg-studio-canvas/55 p-4 shadow-xs dark:bg-studio-elevated/30">
      <div className="flex items-center justify-between gap-2 border-b border-studio-border pb-2.5">
        <h3 className="flex items-center gap-2 font-display text-xs font-semibold tracking-tight text-studio-ink">
          <span aria-hidden="true" className="flex h-4 w-4 shrink-0 items-center justify-center">
            {icon}
          </span>
          <span>{title}</span>
        </h3>
        {headerAction}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

interface StyledSelectProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}

function StyledSelect({ id, value, onChange, children }: StyledSelectProps) {
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full appearance-none rounded-lg border border-studio-border-strong bg-studio-surface py-2 pr-8 pl-3 text-xs font-medium text-studio-ink transition-colors hover:border-studio-subtle focus:border-signal focus:outline-none"
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-studio-muted"
      />
    </div>
  );
}

interface ShortcutItemMeta {
  id: ShortcutActionId;
  labelPt: string;
  labelEn: string;
  hintPt: string;
  hintEn: string;
  mode: 'global' | 'local';
}

const SHORTCUT_ITEMS: ReadonlyArray<ShortcutItemMeta> = [
  {
    id: 'globalSummon',
    labelPt: 'Chamar HUD & Focar Texto (Global)',
    labelEn: 'Summon HUD & Focus Composer (Global)',
    hintPt: 'Funciona sobre qualquer jogo ou app',
    hintEn: 'Works over any game or app',
    mode: 'global',
  },
  {
    id: 'checkGrammar',
    labelPt: 'Verificar Gramática',
    labelEn: 'Check Grammar',
    hintPt: 'Dispara análise LanguageTool HTTPS',
    hintEn: 'Runs LanguageTool HTTPS check',
    mode: 'local',
  },
  {
    id: 'stopAudio',
    labelPt: 'Parar Áudio / Limpar Fila',
    labelEn: 'Stop Audio / Clear Queue',
    hintPt: 'Interrompe fala atual imediatamente',
    hintEn: 'Cancels active speech immediately',
    mode: 'local',
  },
  {
    id: 'togglePin',
    labelPt: 'Alternar Fixar no Topo (Pin)',
    labelEn: 'Toggle Always on Top (Pin)',
    hintPt: 'Fixa ou solta o overlay sobre janelas',
    hintEn: 'Pins or unpins overlay over windows',
    mode: 'local',
  },
  {
    id: 'toggleMonitorMute',
    labelPt: 'Silenciar Monitoramento (Fone)',
    labelEn: 'Mute Monitoring (Headset)',
    hintPt: 'Muta sua cópia de retorno no fone',
    hintEn: 'Mutes your local headset monitor',
    mode: 'local',
  },
  {
    id: 'focusComposer',
    labelPt: 'Focar Caixa de Texto (Local)',
    labelEn: 'Focus Text Composer (Local)',
    hintPt: 'Puxa cursor com brilho no campo de fala',
    hintEn: 'Focuses speech box with shimmer halo',
    mode: 'local',
  },
];

export function SettingsDrawer({
  isOpen,
  onClose,
  theme,
  onThemeChange,
  settings,
  devices,
  devicesLoading,
  autostartEnabled,
  shortcutError,
  returnFocusRef,
  onSliderDragChange,
  onShortcutRecordingChange,
  onUpdateSettings,
  onUpdateProsody,
  onUpdateShortcut,
  onUpdateLocalShortcut,
  onResetShortcuts,
  onToggleReturnFocus,
  onToggleAutostart,
  onRefreshDevices,
  onTestAudio,
}: SettingsDrawerProps) {
  const { tr } = useI18n();
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [recordingAction, setRecordingAction] = useState<ShortcutActionId | null>(null);
  const [shortcutFeedback, setShortcutFeedback] = useState<{
    tone: 'error' | 'warning';
    text: string;
  } | null>(null);
  const [isTestingAudio, setIsTestingAudio] = useState(false);

  const isRecordingAny = recordingAction !== null;

  useEffect(() => {
    onShortcutRecordingChange(isRecordingAny);
  }, [isRecordingAny, onShortcutRecordingChange]);

  useModalFocusTrap({
    isOpen,
    containerRef: drawerRef,
    initialFocusRef: closeBtnRef,
    returnFocusRef,
    onClose,
    disableEscape: isRecordingAny,
  });

  useEffect(() => {
    if (!isOpen) {
      setRecordingAction(null);
      setShortcutFeedback(null);
      onSliderDragChange(false);
    }
  }, [isOpen, onSliderDragChange]);

  const getShortcutValue = (actionId: ShortcutActionId): string => {
    if (actionId === 'globalSummon') return settings.globalShortcut;
    return settings.localShortcuts[actionId];
  };

  useEffect(() => {
    if (!recordingAction) return;
    const meta = SHORTCUT_ITEMS.find((item) => item.id === recordingAction);
    if (!meta) return;

    const handleCaptureKeyDown = (event: globalThis.KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (event.key === 'Escape') {
        setRecordingAction(null);
        setShortcutFeedback(null);
        return;
      }

      const candidate = formatEventToShortcut(event, meta.mode);
      if (!candidate) {
        setShortcutFeedback({
          tone: 'warning',
          text:
            meta.mode === 'global'
              ? tr(
                  'Use ao menos um modificador (Alt, Ctrl ou Shift) + tecla.',
                  'Use at least one modifier (Alt, Ctrl, or Shift) + key.',
                )
              : tr(
                  'Use modificador + tecla (ex: Ctrl+K), tecla F1–F12 ou "/".',
                  'Use modifier + key (e.g. Ctrl+K), F1–F12, or "/".',
                ),
        });
        return;
      }

      const conflictId = findShortcutConflict(
        meta.id,
        candidate,
        settings.globalShortcut,
        settings.localShortcuts,
      );

      if (conflictId) {
        const conflictMeta = SHORTCUT_ITEMS.find((item) => item.id === conflictId);
        const conflictLabel = conflictMeta ? tr(conflictMeta.labelPt, conflictMeta.labelEn) : conflictId;
        setShortcutFeedback({
          tone: 'error',
          text: tr(
            `Conflito: "${candidate}" já está atribuído a "${conflictLabel}".`,
            `Conflict: "${candidate}" is already bound to "${conflictLabel}".`,
          ),
        });
        return;
      }

      setRecordingAction(null);
      setShortcutFeedback(null);

      if (meta.id === 'globalSummon') {
        void onUpdateShortcut(candidate);
      } else {
        onUpdateLocalShortcut(meta.id, candidate);
      }
    };

    window.addEventListener('keydown', handleCaptureKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, { capture: true });
    };
  }, [
    recordingAction,
    settings.globalShortcut,
    settings.localShortcuts,
    onUpdateShortcut,
    onUpdateLocalShortcut,
    tr,
  ]);

  const handleTestClick = async () => {
    setIsTestingAudio(true);
    try {
      await onTestAudio();
    } finally {
      setIsTestingAudio(false);
    }
  };

  const sliderDragProps = {
    onPointerDown: () => onSliderDragChange(true),
    onPointerUp: () => onSliderDragChange(false),
    onPointerCancel: () => onSliderDragChange(false),
    onBlur: () => onSliderDragChange(false),
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-label={tr('Configurações do GhostSpeak HUD', 'GhostSpeak HUD Settings')}
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 14 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-0 z-50 flex flex-col bg-studio-surface/98 backdrop-blur-md"
        >
          {/* Header */}
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-studio-border bg-studio-elevated/80 px-4">
            <h2 className="flex items-center gap-2 font-display text-xs font-semibold tracking-tight text-studio-ink">
              <SlidersHorizontal className="h-3.5 w-3.5 text-signal" aria-hidden="true" />
              <span>{tr('Configurações', 'Settings')}</span>
            </h2>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label={tr('Fechar configurações', 'Close settings')}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-studio-muted transition-colors hover:bg-studio-surface hover:text-studio-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Modular Cards Container */}
          <div className="hud-scroll min-h-0 flex-1 overflow-y-auto text-xs">
            <div className="mx-auto max-w-2xl space-y-4 p-4">
              {/* Card 1 — Appearance & Language */}
              <SettingsCard
                title={tr('Aparência e Idioma', 'Appearance & Language')}
                icon={<Palette className="h-4 w-4 text-signal" />}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-medium text-studio-ink">
                    <SunMoon className="h-3.5 w-3.5 text-studio-muted" aria-hidden="true" />
                    <span>{tr('Tema visual', 'Color theme')}</span>
                  </span>
                  <div
                    role="group"
                    aria-label={tr('Alternar tema claro e escuro', 'Toggle light and dark theme')}
                    className="inline-flex items-center gap-1 rounded-lg border border-studio-border bg-studio-elevated p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => onThemeChange('dark')}
                      aria-pressed={theme === 'dark'}
                      className={`flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors ${
                        theme === 'dark'
                          ? 'bg-studio-surface text-studio-ink ring-1 ring-signal/45 shadow-xs'
                          : 'text-studio-muted hover:text-studio-ink'
                      }`}
                    >
                      <Moon className="h-3 w-3" aria-hidden="true" />
                      <span>{tr('Escuro OLED', 'Dark OLED')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onThemeChange('light')}
                      aria-pressed={theme === 'light'}
                      className={`flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors ${
                        theme === 'light'
                          ? 'bg-studio-surface text-studio-ink ring-1 ring-signal/45 shadow-xs'
                          : 'text-studio-muted hover:text-studio-ink'
                      }`}
                    >
                      <Sun className="h-3 w-3" aria-hidden="true" />
                      <span>{tr('Claro Papel', 'Warm Paper')}</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-medium text-studio-ink">
                    <Languages className="h-3.5 w-3.5 text-studio-muted" aria-hidden="true" />
                    <span>{tr('Idioma', 'Language')}</span>
                  </span>
                  <LanguageSwitch />
                </div>

                <ToggleRow
                  id="toggle-show-shortcuts"
                  icon={<Keyboard className="h-3.5 w-3.5" />}
                  label={tr('Mostrar dicas de atalhos', 'Show shortcut hints')}
                  description={tr(
                    'Exibe as teclas de atalho nos botões principais da interface',
                    'Displays keycap shortcut hints on main toolbar buttons',
                  )}
                  checked={settings.showShortcuts}
                  onChange={(checked) => onUpdateSettings({ showShortcuts: checked })}
                />
              </SettingsCard>

              {/* Card 2 — Dual-Sink Audio Routing */}
              <SettingsCard
                title={tr('Roteamento Dual-Sink', 'Dual-Sink Audio Routing')}
                icon={<AudioLines className="h-4 w-4 text-signal" />}
                headerAction={
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void onRefreshDevices()}
                      disabled={devicesLoading}
                      aria-label={tr('Atualizar dispositivos de áudio', 'Refresh audio devices')}
                      className="flex h-6 items-center gap-1 rounded-md border border-studio-border bg-studio-surface px-2 text-[11px] font-medium text-studio-ink transition-colors hover:border-studio-border-strong disabled:opacity-45"
                    >
                      <RefreshCw className={`h-3 w-3 ${devicesLoading ? 'animate-spin' : ''}`} />
                      <span>{tr('Atualizar', 'Refresh')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTestClick()}
                      disabled={isTestingAudio}
                      className="flex h-6 items-center gap-1 rounded-md bg-signal-cta px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-signal-cta-hover disabled:opacity-45"
                    >
                      <Volume2 className="h-3 w-3" />
                      <span>{tr('Testar Áudio', 'Test Audio')}</span>
                    </button>
                  </div>
                }
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="primary-device"
                    className="flex items-center gap-1.5 text-[11px] font-medium text-studio-muted"
                  >
                    <Cable className="h-3.5 w-3.5 text-signal" aria-hidden="true" />
                    <span>
                      {tr(
                        'Saída Primária (ex: VB-Cable para Discord / Jogo)',
                        'Primary Output (e.g. VB-Cable for Discord / Game)',
                      )}
                    </span>
                  </label>
                  <StyledSelect
                    id="primary-device"
                    value={settings.primaryDevice ?? ''}
                    onChange={(val) =>
                      onUpdateSettings(
                        { primaryDevice: val ? val : null },
                        tr('Saída primária salva', 'Primary output saved'),
                      )
                    }
                  >
                    <option value="">{tr('Padrão do Sistema', 'System Default')}</option>
                    {devices.map((dev) => (
                      <option key={dev.name} value={dev.name}>
                        {dev.name}
                        {dev.isVirtualCable ? ' [Virtual]' : ''}
                        {dev.isDefault ? tr(' (Padrão)', ' (Default)') : ''}
                      </option>
                    ))}
                  </StyledSelect>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="primary-volume"
                      className="flex items-center gap-1.5 font-medium text-studio-muted"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-studio-subtle" aria-hidden="true" />
                      <span>{tr('Volume Primário', 'Primary Volume')}</span>
                    </label>
                    <span className="font-mono font-medium text-studio-ink tabular-nums">
                      {Math.round(settings.primaryVolume * 100)}%
                    </span>
                  </div>
                  <input
                    id="primary-volume"
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={settings.primaryVolume}
                    onChange={(e) => onUpdateSettings({ primaryVolume: Number(e.target.value) })}
                    className="hud-slider"
                    {...sliderDragProps}
                  />
                </div>

                <div className="space-y-1.5 border-t border-studio-border/70 pt-2.5">
                  <label
                    htmlFor="monitor-device"
                    className="flex items-center gap-1.5 text-[11px] font-medium text-studio-muted"
                  >
                    <Headphones className="h-3.5 w-3.5 text-viridian" aria-hidden="true" />
                    <span>
                      {tr(
                        'Saída de Monitoramento (seu fone de ouvido)',
                        'Monitoring Output (your headset)',
                      )}
                    </span>
                  </label>
                  <StyledSelect
                    id="monitor-device"
                    value={settings.monitorDevice ?? ''}
                    onChange={(val) =>
                      onUpdateSettings(
                        { monitorDevice: val ? val : null },
                        tr('Saída de monitoramento salva', 'Monitoring output saved'),
                      )
                    }
                  >
                    <option value="">
                      {tr(
                        'Desativado (somente saída primária)',
                        'Disabled (primary output only)',
                      )}
                    </option>
                    {devices.map((dev) => (
                      <option key={dev.name} value={dev.name}>
                        {dev.name}
                        {dev.isDefault ? tr(' (Padrão)', ' (Default)') : ''}
                      </option>
                    ))}
                  </StyledSelect>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="monitor-volume"
                      className="flex items-center gap-1.5 font-medium text-studio-muted"
                    >
                      <Volume1 className="h-3.5 w-3.5 text-studio-subtle" aria-hidden="true" />
                      <span>{tr('Volume Monitoramento', 'Monitor Volume')}</span>
                    </label>
                    <span className="font-mono font-medium text-studio-ink tabular-nums">
                      {settings.monitorMuted
                        ? tr('Mutado', 'Muted')
                        : `${Math.round(settings.monitorVolume * 100)}%`}
                    </span>
                  </div>
                  <input
                    id="monitor-volume"
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={settings.monitorVolume}
                    onChange={(e) => onUpdateSettings({ monitorVolume: Number(e.target.value) })}
                    className="hud-slider hud-slider--viridian"
                    {...sliderDragProps}
                  />
                </div>

                <ToggleRow
                  id="toggle-monitor-muted"
                  icon={<VolumeX className="h-3.5 w-3.5" />}
                  label={tr('Silenciar monitoramento no fone', 'Mute headset monitoring')}
                  checked={settings.monitorMuted}
                  onChange={(checked) =>
                    onUpdateSettings(
                      { monitorMuted: checked },
                      checked
                        ? tr('Monitoramento silenciado', 'Monitor muted')
                        : tr('Monitoramento reativado', 'Monitor unmuted'),
                    )
                  }
                />
              </SettingsCard>

              {/* Card 3 — Voice & Prosody (SSML) */}
              <SettingsCard
                title={tr('Voz e Prosódia (SSML)', 'Voice & Prosody (SSML)')}
                icon={<AudioWaveform className="h-4 w-4 text-viridian" />}
                headerAction={
                  <button
                    type="button"
                    onClick={() => onUpdateProsody({ ratePercent: 0, pitchHz: 0, volumePercent: 0 })}
                    className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-studio-muted transition-colors hover:bg-studio-surface hover:text-studio-ink"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{tr('Resetar', 'Reset')}</span>
                  </button>
                }
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="prosody-rate"
                      className="flex items-center gap-1.5 font-medium text-studio-muted"
                    >
                      <Gauge className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
                      <span>{tr('Velocidade (Rate)', 'Speed (Rate)')}</span>
                    </label>
                    <span className="font-mono font-medium text-cobalt tabular-nums">
                      {settings.prosody.ratePercent >= 0
                        ? `+${settings.prosody.ratePercent}%`
                        : `${settings.prosody.ratePercent}%`}
                    </span>
                  </div>
                  <input
                    id="prosody-rate"
                    type="range"
                    min={-50}
                    max={100}
                    step={5}
                    value={settings.prosody.ratePercent}
                    onChange={(e) => onUpdateProsody({ ratePercent: Number(e.target.value) })}
                    className="hud-slider hud-slider--cobalt"
                    {...sliderDragProps}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="prosody-pitch"
                      className="flex items-center gap-1.5 font-medium text-studio-muted"
                    >
                      <Music2 className="h-3.5 w-3.5 text-viridian" aria-hidden="true" />
                      <span>{tr('Tom (Pitch)', 'Pitch')}</span>
                    </label>
                    <span className="font-mono font-medium text-viridian tabular-nums">
                      {settings.prosody.pitchHz >= 0
                        ? `+${settings.prosody.pitchHz}Hz`
                        : `${settings.prosody.pitchHz}Hz`}
                    </span>
                  </div>
                  <input
                    id="prosody-pitch"
                    type="range"
                    min={-50}
                    max={50}
                    step={2}
                    value={settings.prosody.pitchHz}
                    onChange={(e) => onUpdateProsody({ pitchHz: Number(e.target.value) })}
                    className="hud-slider hud-slider--viridian"
                    {...sliderDragProps}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="prosody-volume"
                      className="flex items-center gap-1.5 font-medium text-studio-muted"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-signal" aria-hidden="true" />
                      <span>{tr('Volume da Voz', 'Voice Volume')}</span>
                    </label>
                    <span className="font-mono font-medium text-studio-ink tabular-nums">
                      {settings.prosody.volumePercent >= 0
                        ? `+${settings.prosody.volumePercent}%`
                        : `${settings.prosody.volumePercent}%`}
                    </span>
                  </div>
                  <input
                    id="prosody-volume"
                    type="range"
                    min={-100}
                    max={100}
                    step={5}
                    value={settings.prosody.volumePercent}
                    onChange={(e) => onUpdateProsody({ volumePercent: Number(e.target.value) })}
                    className="hud-slider"
                    {...sliderDragProps}
                  />
                </div>
              </SettingsCard>

              {/* Card 4 — Customizable Keyboard Shortcuts */}
              <SettingsCard
                title={tr('Atalhos de Teclado', 'Keyboard Shortcuts')}
                icon={<Keyboard className="h-4 w-4 text-ochre" />}
                headerAction={
                  <button
                    type="button"
                    onClick={() => {
                      setRecordingAction(null);
                      setShortcutFeedback(null);
                      void onResetShortcuts();
                    }}
                    className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-studio-muted transition-colors hover:bg-studio-surface hover:text-studio-ink"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{tr('Resetar padrões', 'Reset defaults')}</span>
                  </button>
                }
              >
                <div className="divide-y divide-studio-border/65">
                  {SHORTCUT_ITEMS.map((meta) => {
                    const isListening = recordingAction === meta.id;
                    const currentValue = getShortcutValue(meta.id);
                    const label = tr(meta.labelPt, meta.labelEn);
                    const hint = tr(meta.hintPt, meta.hintEn);

                    return (
                      <div
                        key={meta.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-studio-ink">{label}</div>
                          <div className="text-[11px] text-studio-muted">{hint}</div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {!isListening && (
                            <ShortcutKeySequence shortcut={currentValue} variant="default" visible />
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setShortcutFeedback(null);
                              setRecordingAction((prev) => (prev === meta.id ? null : meta.id));
                            }}
                            aria-label={
                              isListening
                                ? tr(`Gravando atalho para ${label}`, `Recording shortcut for ${label}`)
                                : tr(`Gravar tecla para ${label}`, `Record key for ${label}`)
                            }
                            className={`flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
                              isListening
                                ? 'animate-pulse border-cobalt bg-cobalt/15 text-cobalt'
                                : 'border-studio-border-strong bg-studio-surface text-studio-muted hover:border-signal hover:text-studio-ink'
                            }`}
                          >
                            {isListening
                              ? tr('Ouvindo... (Esc cancela)', 'Listening... (Esc cancels)')
                              : tr('Gravar tecla...', 'Record key...')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(shortcutError || shortcutFeedback) && (
                  <p
                    role="alert"
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                      shortcutError || shortcutFeedback?.tone === 'error'
                        ? 'border-crimson/35 bg-crimson/10 text-crimson'
                        : 'border-ochre/35 bg-ochre/10 text-ochre'
                    }`}
                  >
                    {shortcutError ?? shortcutFeedback?.text}
                  </p>
                )}
              </SettingsCard>

              {/* Card 5 — HUD Behavior & System */}
              <SettingsCard
                title={tr('Comportamento do HUD & Sistema', 'HUD Behavior & System')}
                icon={<Layers className="h-4 w-4 text-signal" />}
              >
                <ToggleRow
                  id="toggle-ghost-fade"
                  icon={<Ghost className="h-3.5 w-3.5" />}
                  label={tr('Ghost Fade (Auto-esmaecer inativo)', 'Ghost Fade (Idle auto-dim)')}
                  checked={settings.ghostFadeEnabled}
                  onChange={(checked) => onUpdateSettings({ ghostFadeEnabled: checked })}
                />

                <div className="space-y-2.5 pl-6">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <label
                        htmlFor="ghost-opacity"
                        className="flex items-center gap-1.5 font-medium text-studio-muted"
                      >
                        <Ghost className="h-3.5 w-3.5 text-studio-subtle" aria-hidden="true" />
                        <span>{tr('Ghost Fade (Opacidade inativa)', 'Ghost Fade (Inactive opacity)')}</span>
                      </label>
                      <span className="font-mono font-medium text-studio-ink tabular-nums">
                        {Math.round(settings.ghostFadeOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      id="ghost-opacity"
                      type="range"
                      min={0.1}
                      max={0.95}
                      step={0.05}
                      disabled={!settings.ghostFadeEnabled}
                      value={settings.ghostFadeOpacity}
                      onChange={(e) =>
                        onUpdateSettings({ ghostFadeOpacity: Number(e.target.value) })
                      }
                      className="hud-slider"
                      {...sliderDragProps}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <label
                        htmlFor="ghost-delay"
                        className="flex items-center gap-1.5 font-medium text-studio-muted"
                      >
                        <Timer className="h-3.5 w-3.5 text-studio-subtle" aria-hidden="true" />
                        <span>{tr('Tempo até esmaecer (Delay)', 'Fade-out delay')}</span>
                      </label>
                      <span className="font-mono font-medium text-studio-ink tabular-nums">
                        {settings.ghostFadeDelaySec}s
                      </span>
                    </div>
                    <input
                      id="ghost-delay"
                      type="range"
                      min={1}
                      max={30}
                      step={1}
                      disabled={!settings.ghostFadeEnabled}
                      value={settings.ghostFadeDelaySec}
                      onChange={(e) =>
                        onUpdateSettings({ ghostFadeDelaySec: Number(e.target.value) })
                      }
                      className="hud-slider"
                      {...sliderDragProps}
                    />
                  </div>
                </div>

                <ToggleRow
                  id="toggle-return-focus"
                  icon={<CornerDownLeft className="h-3.5 w-3.5" />}
                  label={tr('Devolver foco ao jogo após falar', 'Return focus to game after speaking')}
                  description={tr(
                    'Restaura automaticamente a janela anterior ao enviar a fala.',
                    'Automatically restores the previous window when speech is sent.',
                  )}
                  checked={settings.returnFocusToGame}
                  onChange={() => void onToggleReturnFocus()}
                />

                <ToggleRow
                  id="toggle-clear-summon"
                  icon={<Eraser className="h-3.5 w-3.5" />}
                  label={tr('Limpar texto ao chamar atalho', 'Clear text on global summon')}
                  checked={settings.clearOnSummon}
                  onChange={(checked) => onUpdateSettings({ clearOnSummon: checked })}
                />

                <ToggleRow
                  id="toggle-select-summon"
                  icon={<TextCursorInput className="h-3.5 w-3.5" />}
                  label={tr(
                    'Selecionar texto existente ao chamar atalho',
                    'Select existing text on global summon',
                  )}
                  checked={settings.selectAllOnSummon}
                  onChange={(checked) => onUpdateSettings({ selectAllOnSummon: checked })}
                />

                <div className="space-y-1.5 border-t border-studio-border/70 pt-2.5">
                  <label
                    htmlFor="grammar-lang"
                    className="flex items-center gap-1.5 text-[11px] font-medium text-studio-muted"
                  >
                    <SpellCheck className="h-3.5 w-3.5 text-studio-subtle" aria-hidden="true" />
                    <span>
                      {tr(
                        'Idioma do corretor LanguageTool (HTTPS)',
                        'LanguageTool grammar language (HTTPS)',
                      )}
                    </span>
                  </label>
                  <StyledSelect
                    id="grammar-lang"
                    value={settings.grammarLanguage}
                    onChange={(val) =>
                      onUpdateSettings({ grammarLanguage: val as GrammarLanguageMode })
                    }
                  >
                    <option value="voice">
                      {tr('Seguir idioma da voz selecionada', 'Follow selected voice locale')}
                    </option>
                    <option value="auto">
                      {tr('Detectar automaticamente', 'Auto-detect language')}
                    </option>
                    <option value="pt-BR">Português (Brasil)</option>
                    <option value="en-US">English (US)</option>
                  </StyledSelect>
                </div>

                <ToggleRow
                  id="toggle-autostart"
                  icon={<Power className="h-3.5 w-3.5" />}
                  label={tr('Iniciar com o Windows', 'Start with Windows')}
                  description={tr(
                    'Inicia minimizado silenciosamente na bandeja do sistema.',
                    'Starts silently minimized to the System Tray.',
                  )}
                  checked={autostartEnabled}
                  onChange={(checked) => void onToggleAutostart(checked)}
                />
              </SettingsCard>

              {/* Card 6 — About GhostSpeak */}
              <SettingsCard
                title={tr('Sobre o GhostSpeak', 'About GhostSpeak')}
                icon={<Info className="h-4 w-4 text-signal" />}
                headerAction={
                  <span className="rounded-md border border-studio-border bg-studio-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-studio-muted">
                    MIT
                  </span>
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-studio-border-strong bg-studio-surface shadow-xs">
                      <GhostSpeakLogo className="h-8 w-8 text-studio-ink" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display text-sm font-semibold tracking-tight text-studio-ink">
                        GhostSpeak<sup className="ml-0.5 text-[9px] text-studio-muted">™</sup> HUD
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-studio-muted tabular-nums">
                        v0.1.0 · Local-First · Tauri v2
                      </div>
                    </div>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-studio-muted">
                  {tr(
                    'Síntese neural Edge TTS 100% em memória com roteamento Dual-Sink nativo, retorno de foco Win32 para jogos e zero telemetria.',
                    '100% in-memory Edge TTS neural synthesis with native Dual-Sink audio routing, Win32 game focus return, and zero telemetry.',
                  )}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-studio-border bg-studio-surface/70 p-3.5">
                  <div className="flex items-center gap-3.5">
                    <AuthorLogo className="h-10 w-auto" alt="RxSaturn logo" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-medium text-studio-muted">
                        © GhostSpeak<sup className="ml-0.5 text-[8px]">™</sup> 2026
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-xs text-studio-muted">
                        <span>{tr('Feito com', 'Built with')}</span>
                        <kbd
                          aria-label={tr('carinho', 'love')}
                          className="kbd-badge kbd-badge--micro relative mx-0.5 !pointer-events-auto !text-signal-cta"
                        >
                          ♥
                        </kbd>
                        <span>{tr('por', 'by')}</span>
                        <strong className="font-semibold text-studio-ink">RxSaturn</strong>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void openExternalUrl(AUTHOR_GITHUB_URL).catch(() => {})}
                    title={AUTHOR_GITHUB_URL}
                    aria-label={`GitHub · RxSaturn (${AUTHOR_GITHUB_URL})`}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-studio-border-strong bg-studio-elevated px-3 text-[11px] font-semibold text-studio-ink transition-colors hover:border-signal hover:bg-studio-surface hover:text-signal"
                  >
                    <GitHubMark className="h-3.5 w-3.5" />
                    <span>GitHub · RxSaturn</span>
                    <ExternalLink className="h-3 w-3 text-studio-muted" aria-hidden="true" />
                  </button>
                </div>
              </SettingsCard>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
