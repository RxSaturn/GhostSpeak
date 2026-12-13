import { useState } from 'react';

export interface AuthorLogoProps {
  className?: string;
  alt?: string;
}

function RxFallbackMonogram({ className = '', alt }: { className?: string; alt: string }) {
  return (
    <svg
      viewBox="0 0 44 24"
      fill="none"
      role="img"
      aria-label={alt}
      className={`inline-block shrink-0 text-studio-ink ${className}`.trim()}
    >
      <path
        d="M6.5 4.5 2.5 12l4 7.5M37.5 4.5l4 7.5-4 7.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.72"
      />
      <text
        x="22"
        y="16.5"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="var(--font-display)"
        fontSize="13"
        fontWeight="800"
        letterSpacing="-0.04em"
      >
        Rx
      </text>
    </svg>
  );
}

/**
 * Theme-aware author signature mark.
 * Renders `/author-logo-light.png` in Warm Paper Light Mode and `/author-logo-dark.png` in Darkroom OLED Mode,
 * with a crisp inline vector `Rx` monogram fallback if a PNG asset is unavailable.
 */
export function AuthorLogo({ className = 'h-4 w-auto', alt = 'RxSaturn logo' }: AuthorLogoProps) {
  const [lightFailed, setLightFailed] = useState(false);
  const [darkFailed, setDarkFailed] = useState(false);

  return (
    <span className="inline-flex shrink-0 items-center">
      {lightFailed ? (
        <RxFallbackMonogram className={`block dark:hidden ${className}`} alt={alt} />
      ) : (
        <img
          src="/author-logo-light.png"
          alt={alt}
          decoding="async"
          draggable={false}
          onError={() => setLightFailed(true)}
          className={`block shrink-0 object-contain select-none dark:hidden ${className}`.trim()}
        />
      )}

      {darkFailed ? (
        <RxFallbackMonogram className={`hidden dark:block ${className}`} alt={alt} />
      ) : (
        <img
          src="/author-logo-dark.png"
          alt={alt}
          decoding="async"
          draggable={false}
          onError={() => setDarkFailed(true)}
          className={`hidden shrink-0 object-contain select-none dark:block ${className}`.trim()}
        />
      )}
    </span>
  );
}
