import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { splitShortcutTokens } from '../lib/shortcuts';

export type ShortcutBadgeVariant = 'default' | 'micro' | 'symbol';

export interface ShortcutBadgeProps {
  children: ReactNode;
  variant?: ShortcutBadgeVariant;
  staggerIndex?: number;
  visible?: boolean;
  className?: string;
}

export function ShortcutBadge({
  children,
  variant = 'default',
  staggerIndex = 0,
  visible = true,
  className = '',
}: ShortcutBadgeProps) {
  if (!visible) return null;

  const variantClass =
    variant === 'micro'
      ? 'kbd-badge--micro'
      : variant === 'symbol'
        ? 'kbd-badge--symbol'
        : '';

  const style = {
    '--kbd-stagger': `${staggerIndex * 20}ms`,
  } as CSSProperties;

  return (
    <kbd style={style} className={`kbd-badge ${variantClass} ${className}`.trim()}>
      {children}
    </kbd>
  );
}

export interface ShortcutKeySequenceProps {
  shortcut: string;
  variant?: ShortcutBadgeVariant;
  visible?: boolean;
  staggerStart?: number;
  separatorClassName?: string;
}

export function ShortcutKeySequence({
  shortcut,
  variant = 'micro',
  visible = true,
  staggerStart = 0,
  separatorClassName = 'text-[9px] font-mono text-studio-subtle',
}: ShortcutKeySequenceProps) {
  if (!visible) return null;
  const tokens = splitShortcutTokens(shortcut);
  if (tokens.length === 0) return null;

  return (
    <span className="inline-flex items-center gap-0.5 align-middle">
      {tokens.map((token, idx) => (
        <Fragment key={`${token}-${idx}`}>
          {idx > 0 && (
            <span aria-hidden="true" className={separatorClassName}>
              +
            </span>
          )}
          <ShortcutBadge variant={variant} staggerIndex={staggerStart + idx} visible>
            {token}
          </ShortcutBadge>
        </Fragment>
      ))}
    </span>
  );
}
