import { useI18n } from '../i18n';
import { openExternalUrl } from '../lib/tauri';
import { AuthorLogo } from './AuthorLogo';

export const AUTHOR_GITHUB_URL = 'https://github.com/RxSaturn';

export function GitHubMark({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
      />
    </svg>
  );
}

export interface BrandFooterProps {
  className?: string;
}

export function BrandFooter({ className = '' }: BrandFooterProps) {
  const { tr } = useI18n();

  const handleOpenGitHub = () => {
    void openExternalUrl(AUTHOR_GITHUB_URL).catch(() => {});
  };

  return (
    <footer
      aria-label={tr('Assinatura autoral do GhostSpeak HUD', 'GhostSpeak HUD author signature')}
      className={`flex h-7 shrink-0 items-center justify-between gap-2 border-t border-studio-border/60 bg-studio-canvas/40 px-3 text-[10px] text-studio-subtle select-none ${className}`.trim()}
    >
      <div className="hud-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap">
        <span className="font-medium text-studio-muted">
          © GhostSpeak<sup className="ml-0.5 text-[8px]">™</sup> 2026
        </span>

        <span aria-hidden="true" className="text-studio-border-strong">
          |
        </span>

        <span className="inline-flex items-center gap-1">
          <span>{tr('Feito com', 'Built with')}</span>
          <kbd
            aria-label={tr('carinho', 'love')}
            className="kbd-badge kbd-badge--micro relative mx-0.5 !pointer-events-auto !text-signal-cta"
          >
            ♥
          </kbd>
          <span>{tr('por', 'by')}</span>
          <strong className="font-semibold text-studio-ink">RxSaturn</strong>
          <AuthorLogo className="ml-1.5 h-[20px] w-auto" alt="RxSaturn logo" />
        </span>

        <span aria-hidden="true" className="text-studio-border-strong">
          |
        </span>

        <button
          type="button"
          onClick={handleOpenGitHub}
          title={AUTHOR_GITHUB_URL}
          aria-label={`GitHub · RxSaturn (${AUTHOR_GITHUB_URL})`}
          className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-studio-subtle transition-colors hover:text-studio-ink"
        >
          <GitHubMark className="h-3 w-3" />
          <span>RxSaturn</span>
        </button>
      </div>
    </footer>
  );
}
