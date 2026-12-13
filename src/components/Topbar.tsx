import type { ReactNode, RefObject } from 'react';
import {
  AudioWaveform,
  ChevronDown,
  CornerUpLeft,
  GripHorizontal,
  HeadphoneOff,
  Headphones,
  Pin,
  PinOff,
  Settings,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { LocalShortcuts } from '../lib/shortcuts';
import type { VoiceInfo } from '../lib/tauri';
import { formatVoiceDisplayName } from '../lib/voices';
import { GhostSpeakLogo } from './GhostSpeakLogo';

export interface TopbarProps {
  selectedVoice: VoiceInfo | null;
  selectedVoiceFallbackName: string;
  isSpeaking: boolean;
  isVoicePopoverOpen: boolean;
  onToggleVoicePopover: () => void;
  voiceTriggerRef?: RefObject<HTMLButtonElement | null>;
  alwaysOnTop: boolean;
  onToggleAlwaysOnTop: () => void;
  monitorMuted: boolean;
  onToggleMonitorMuted: () => void;
  returnFocusToGame: boolean;
  onToggleReturnFocus: () => void;
  isSettingsOpen: boolean;
  onToggleSettings: () => void;
  onHideToTray: () => void;
  globalShortcut: string;
  localShortcuts: LocalShortcuts;
}

interface TopbarActionButtonProps {
  onClick: () => void;
  active?: boolean;
  ledTone?: 'signal' | 'ochre' | 'viridian';
  ariaLabel: string;
  tooltipAction: string;
  tooltipShortcut?: string;
  compactLabel?: string;
  dangerHover?: boolean;
  pressed?: boolean;
  children: ReactNode;
}

function TopbarActionButton({
  onClick,
  active = false,
  ledTone = 'signal',
  ariaLabel,
  tooltipAction,
  tooltipShortcut,
  compactLabel,
  dangerHover = false,
  pressed,
  children,
}: TopbarActionButtonProps) {
  const ledClass = active
    ? ledTone === 'viridian'
      ? 'bg-viridian shadow-[0_0_6px_var(--studio-viridian)]'
      : ledTone === 'ochre'
        ? 'bg-ochre shadow-[0_0_6px_var(--studio-ochre)]'
        : 'bg-signal shadow-[0_0_6px_var(--studio-signal)]'
    : 'bg-studio-subtle/40';

  const activeSurface = active
    ? ledTone === 'viridian'
      ? 'bg-viridian/12 text-viridian border-viridian/30'
      : ledTone === 'ochre'
        ? 'bg-ochre/14 text-ochre border-ochre/35'
        : 'bg-signal/12 text-signal border-signal/30'
    : dangerHover
      ? 'border-transparent text-studio-muted hover:bg-crimson/14 hover:text-crimson'
      : 'border-transparent text-studio-muted hover:bg-studio-elevated hover:text-studio-ink';

  return (
    <div className="group relative flex items-center">
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        aria-pressed={pressed}
        className={`flex h-7 min-w-7 items-center justify-center gap-1.5 rounded-lg border px-1.5 text-[11px] font-medium transition-colors duration-150 ${activeSurface}`}
      >
        {pressed !== undefined && (
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${ledClass}`}
          />
        )}
        {children}
        {compactLabel && (
          <span className="hidden whitespace-nowrap @[460px]:inline">{compactLabel}</span>
        )}
      </button>

      {/* Dark 2-line tooltip (Action + Shortcut) */}
      <div
        role="tooltip"
        className="pointer-events-none absolute top-full right-0 z-50 mt-1.5 hidden min-w-max rounded-md border border-studio-border-strong bg-studio-ink px-2 py-1 text-left text-[10px] leading-tight text-studio-canvas shadow-lg group-hover:block group-focus-within:block"
      >
        <div className="font-medium whitespace-nowrap">{tooltipAction}</div>
        {tooltipShortcut && (
          <div className="mt-0.5 font-mono text-[9px] opacity-75 whitespace-nowrap">
            {tooltipShortcut}
          </div>
        )}
      </div>
    </div>
  );
}

export function Topbar({
  selectedVoice,
  selectedVoiceFallbackName,
  isSpeaking,
  isVoicePopoverOpen,
  onToggleVoicePopover,
  voiceTriggerRef,
  alwaysOnTop,
  onToggleAlwaysOnTop,
  monitorMuted,
  onToggleMonitorMuted,
  returnFocusToGame,
  onToggleReturnFocus,
  isSettingsOpen,
  onToggleSettings,
  onHideToTray,
  globalShortcut,
  localShortcuts,
}: TopbarProps) {
  const { tr } = useI18n();

  const displayVoiceName = selectedVoice
    ? formatVoiceDisplayName(selectedVoice)
    : selectedVoiceFallbackName;
  const displayLocale = selectedVoice?.locale ?? '';

  return (
    <header
      data-tauri-drag-region
      className="@container flex h-11 shrink-0 items-center justify-between gap-2 border-b border-studio-border bg-studio-surface/95 px-2.5 select-none"
    >
      {/* Left: Drag handle + official GhostSpeak mark separated visually from Voice Command Palette */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5" data-tauri-drag-region>
        <span
          data-tauri-drag-region
          title={tr('GhostSpeak™ HUD · Arraste para mover', 'GhostSpeak™ HUD · Drag to move')}
          className="flex h-7 shrink-0 cursor-grab items-center gap-1 rounded-md px-1 text-studio-ink/90 transition-colors hover:text-studio-ink active:cursor-grabbing"
        >
          <GripHorizontal
            aria-hidden="true"
            className="h-3.5 w-3.5 text-studio-subtle pointer-events-none"
          />
          <GhostSpeakLogo
            title=""
            className="h-[20px] w-[20px] pointer-events-none"
          />
        </span>

        <span aria-hidden="true" className="h-4 w-px shrink-0 bg-studio-border" />

        <button
          ref={voiceTriggerRef}
          type="button"
          onClick={onToggleVoicePopover}
          aria-expanded={isVoicePopoverOpen}
          aria-haspopup="dialog"
          aria-label={tr(
            `Selecionar voz ativa: ${displayVoiceName}`,
            `Select active voice: ${displayVoiceName}`,
          )}
          className={`flex min-w-0 max-w-[270px] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors duration-150 ${
            isVoicePopoverOpen
              ? 'border-signal bg-studio-elevated text-studio-ink shadow-xs'
              : 'border-studio-border bg-studio-elevated/80 text-studio-ink hover:border-studio-border-strong hover:bg-studio-elevated'
          }`}
        >
          <AudioWaveform
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 transition-colors ${
              isSpeaking ? 'animate-pulse text-viridian' : 'text-signal'
            }`}
          />
          <span className="truncate font-display font-semibold tracking-tight">
            {displayVoiceName}
          </span>
          {displayLocale && (
            <span className="shrink-0 rounded bg-studio-surface px-1.5 py-0.5 font-mono text-[10px] leading-none text-studio-muted tabular-nums">
              {displayLocale}
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 text-studio-muted transition-transform duration-150 ${
              isVoicePopoverOpen ? 'rotate-180 text-signal' : ''
            }`}
          />
        </button>

        {/* Remaining horizontal drag region */}
        <div data-tauri-drag-region className="h-full min-w-1 flex-1" />
      </div>

      {/* Right: Functional Braun LED toggles + Settings + Minimize to Tray */}
      <div className="flex shrink-0 items-center gap-0.5">
        <TopbarActionButton
          onClick={onToggleAlwaysOnTop}
          active={alwaysOnTop}
          ledTone="signal"
          pressed={alwaysOnTop}
          ariaLabel={
            alwaysOnTop
              ? tr('Desafixar janela do topo', 'Unpin window from top')
              : tr('Fixar janela no topo', 'Pin window on top')
          }
          tooltipAction={
            alwaysOnTop
              ? tr('Fixado no topo (Ativo)', 'Always on Top (On)')
              : tr('Fixar no topo (Inativo)', 'Always on Top (Off)')
          }
          tooltipShortcut={localShortcuts.togglePin}
          compactLabel={tr('Topo', 'Pin')}
        >
          {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
        </TopbarActionButton>

        <TopbarActionButton
          onClick={onToggleMonitorMuted}
          active={monitorMuted}
          ledTone="ochre"
          pressed={monitorMuted}
          ariaLabel={
            monitorMuted
              ? tr('Reativar áudio de monitoramento', 'Unmute monitoring audio')
              : tr('Silenciar áudio de monitoramento', 'Mute monitoring audio')
          }
          tooltipAction={
            monitorMuted
              ? tr('Monitoramento mutado', 'Monitor Muted')
              : tr('Monitoramento ativo', 'Monitor Active')
          }
          tooltipShortcut={localShortcuts.toggleMonitorMute}
          compactLabel={tr('Fone', 'Mon')}
        >
          {monitorMuted ? (
            <HeadphoneOff className="h-3.5 w-3.5" />
          ) : (
            <Headphones className="h-3.5 w-3.5" />
          )}
        </TopbarActionButton>

        <TopbarActionButton
          onClick={onToggleReturnFocus}
          active={returnFocusToGame}
          ledTone="viridian"
          pressed={returnFocusToGame}
          ariaLabel={
            returnFocusToGame
              ? tr('Desativar retorno automático de foco ao jogo', 'Disable return focus to game')
              : tr('Ativar retorno automático de foco ao jogo', 'Enable return focus to game')
          }
          tooltipAction={
            returnFocusToGame
              ? tr('Devolver foco ao jogo (Ativo)', 'Return Focus to Game (On)')
              : tr('Devolver foco ao jogo (Inativo)', 'Return Focus to Game (Off)')
          }
          tooltipShortcut={globalShortcut}
          compactLabel={tr('Foco', 'Focus')}
        >
          <CornerUpLeft className="h-3.5 w-3.5" />
        </TopbarActionButton>

        <TopbarActionButton
          onClick={onToggleSettings}
          active={isSettingsOpen}
          ledTone="signal"
          ariaLabel={tr('Abrir configurações', 'Open settings')}
          tooltipAction={tr('Configurações', 'Settings')}
          tooltipShortcut={tr('Áudio, tema e atalhos', 'Audio, theme & hotkeys')}
        >
          <Settings className="h-3.5 w-3.5" />
        </TopbarActionButton>

        <TopbarActionButton
          onClick={onHideToTray}
          dangerHover
          ariaLabel={tr('Minimizar para a bandeja do sistema', 'Minimize to system tray')}
          tooltipAction={tr('Minimizar para Bandeja', 'Minimize to Tray')}
          tooltipShortcut={tr('Mantém atalho ativo', 'Keeps hotkey active')}
        >
          <X className="h-3.5 w-3.5" />
        </TopbarActionButton>
      </div>
    </header>
  );
}
