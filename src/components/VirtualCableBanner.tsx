import { AlertTriangle, SlidersHorizontal, X } from 'lucide-react';
import { useI18n } from '../i18n';

export interface VirtualCableBannerProps {
  visible: boolean;
  onDismiss: () => void;
  onOpenSettings: () => void;
}

export function VirtualCableBanner({
  visible,
  onDismiss,
  onOpenSettings,
}: VirtualCableBannerProps) {
  const { tr } = useI18n();

  if (!visible) return null;

  return (
    <aside
      role="status"
      aria-label={tr('Aviso de cabo de áudio virtual', 'Virtual audio cable advisory')}
      className="flex shrink-0 items-center justify-between gap-2 border-b border-ochre/30 bg-ochre/15 px-2.5 py-1.5 text-xs text-studio-ink"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-ochre" aria-hidden="true" />
        <span className="truncate">
          {tr(
            'Nenhum cabo virtual (VB-Cable) detectado. Configure o roteamento de saída.',
            'No virtual cable (VB-Cable) detected. Configure your audio output routing.',
          )}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-6 items-center gap-1 rounded-md border border-ochre/40 bg-studio-surface/80 px-2 text-[11px] font-medium text-studio-ink transition-colors hover:bg-studio-surface"
        >
          <SlidersHorizontal className="h-3 w-3 text-ochre" aria-hidden="true" />
          <span>{tr('Dispositivos', 'Devices')}</span>
        </button>

        <button
          type="button"
          onClick={onDismiss}
          aria-label={tr('Dispensar aviso de cabo virtual', 'Dismiss virtual cable notice')}
          className="flex h-6 w-6 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-surface/70 hover:text-studio-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  );
}
