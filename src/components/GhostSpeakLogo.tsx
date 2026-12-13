export interface GhostSpeakLogoProps {
  className?: string;
  /** Accessible label. Omit (or pass empty string) when rendered purely decoratively. */
  title?: string;
}

/**
 * Official GhostSpeak™ HUD vector emblem: smooth ghost silhouette with a centered
 * studio condenser microphone. Uses `currentColor` so it adapts natively to both
 * Darkroom OLED and Warm Paper Light themes.
 */
export function GhostSpeakLogo({
  className = 'h-5 w-5',
  title = 'GhostSpeak™ HUD',
}: GhostSpeakLogoProps) {
  const isDecorative = !title;

  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={isDecorative ? undefined : 'img'}
      aria-hidden={isDecorative ? true : undefined}
      aria-label={isDecorative ? undefined : title}
      className={`inline-block shrink-0 select-none ${className}`.trim()}
    >
      {/* Outer ghost silhouette */}
      <path
        d="M 50 9.5 C 35.5 9.5 27.4 19.5 27.4 33 C 27.4 50 24.5 68.5 10 70.2 C 10.6 76.5 16.5 79.4 24 78.6 C 29 78 33.8 78.5 36.8 82.8 C 39.8 87.2 44.2 90 50 90 C 55.8 90 60.2 87.2 63.2 82.8 C 66.2 78.5 71 78 76 78.6 C 83.5 79.4 89.4 76.5 90 70.2 C 75.5 68.5 72.6 50 72.6 33 C 72.6 19.5 64.5 9.5 50 9.5 Z"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Centered studio condenser microphone capsule */}
      <rect x="40" y="23.8" width="20" height="34.9" rx="10" fill="currentColor" />

      {/* Microphone U-cradle (yoke) */}
      <path
        d="M 34.4 44.6 V 49 A 15.6 15.6 0 0 0 65.6 49 V 44.6"
        stroke="currentColor"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Pedestal stem & base */}
      <line
        x1="50"
        y1="64.6"
        x2="50"
        y2="74.6"
        stroke="currentColor"
        strokeWidth="3.8"
        strokeLinecap="round"
      />
      <line
        x1="40.2"
        y1="74.6"
        x2="59.8"
        y2="74.6"
        stroke="currentColor"
        strokeWidth="3.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
