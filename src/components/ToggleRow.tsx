import type { ReactNode } from 'react';

export interface ToggleRowProps {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export function ToggleRow({
  id,
  label,
  description,
  icon,
  checked,
  onChange,
  disabled = false,
}: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="flex min-w-0 items-start gap-2">
        {icon && (
          <span
            aria-hidden="true"
            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center text-studio-muted"
          >
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <label
            htmlFor={id}
            className={`block cursor-pointer text-xs font-medium text-studio-ink ${
              disabled ? 'opacity-50' : ''
            }`}
          >
            {label}
          </label>
          {description && (
            <p className="mt-0.5 text-xs leading-snug text-studio-muted">{description}</p>
          )}
        </div>
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-signal disabled:cursor-not-allowed disabled:opacity-45 ${
          checked
            ? 'bg-signal'
            : 'bg-studio-elevated ring-1 ring-inset ring-studio-border-strong'
        }`}
      >
        <span
          aria-hidden="true"
          className={`block h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-150 ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

