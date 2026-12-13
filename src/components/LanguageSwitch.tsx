import { useI18n } from '../i18n';

function BrazilFlagSvg() {
  return (
    <svg
      viewBox="0 0 20 14"
      className="h-3 w-4 shrink-0 rounded-[2px]"
      aria-hidden="true"
    >
      <rect width="20" height="14" fill="#009b3a" />
      <polygon points="10,1.6 18.2,7 10,12.4 1.8,7" fill="#ffdf00" />
      <circle cx="10" cy="7" r="3.1" fill="#002776" />
      <path
        d="M7.1,6.3 Q10,5.2 12.9,7.4"
        fill="none"
        stroke="#ffffff"
        strokeWidth="0.7"
      />
    </svg>
  );
}

function UsUkFlagSvg() {
  return (
    <svg
      viewBox="0 0 20 14"
      className="h-3 w-4 shrink-0 rounded-[2px]"
      aria-hidden="true"
    >
      <rect width="20" height="14" fill="#ffffff" />
      <rect y="0" width="20" height="2" fill="#b22234" />
      <rect y="4" width="20" height="2" fill="#b22234" />
      <rect y="8" width="20" height="2" fill="#b22234" />
      <rect y="12" width="20" height="2" fill="#b22234" />
      <rect width="9" height="8" fill="#3c3b6e" />
      <circle cx="2.5" cy="2.3" r="0.65" fill="#ffffff" />
      <circle cx="5.5" cy="2.3" r="0.65" fill="#ffffff" />
      <circle cx="4" cy="4.2" r="0.65" fill="#ffffff" />
      <circle cx="2.5" cy="6" r="0.65" fill="#ffffff" />
      <circle cx="5.5" cy="6" r="0.65" fill="#ffffff" />
    </svg>
  );
}

export function LanguageSwitch() {
  const { lang, setLang, tr } = useI18n();

  return (
    <div
      role="group"
      aria-label={tr('Idioma da interface', 'Interface language')}
      className="inline-flex items-center gap-1 rounded-lg border border-studio-border bg-studio-elevated p-0.5"
    >
      <button
        type="button"
        onClick={() => setLang('pt')}
        aria-pressed={lang === 'pt'}
        aria-label={tr('Português (Brasil)', 'Portuguese (Brazil)')}
        className={`flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-semibold transition-colors ${
          lang === 'pt'
            ? 'bg-studio-surface text-studio-ink ring-1 ring-signal/45 shadow-xs'
            : 'text-studio-muted hover:text-studio-ink'
        }`}
      >
        <BrazilFlagSvg />
        <span>BR</span>
      </button>

      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        aria-label={tr('Inglês', 'English')}
        className={`flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-semibold transition-colors ${
          lang === 'en'
            ? 'bg-studio-surface text-studio-ink ring-1 ring-signal/45 shadow-xs'
            : 'text-studio-muted hover:text-studio-ink'
        }`}
      >
        <UsUkFlagSvg />
        <span>EN</span>
      </button>
    </div>
  );
}
