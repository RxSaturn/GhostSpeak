import { AnimatePresence, motion } from 'motion/react';

export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

export interface ToastHostProps {
  toast: ToastMessage | null;
}

export function ToastHost({ toast }: ToastHostProps) {
  const dotColor =
    toast?.tone === 'success'
      ? 'bg-viridian'
      : toast?.tone === 'warning'
        ? 'bg-ochre'
        : toast?.tone === 'danger'
          ? 'bg-crimson'
          : 'bg-signal';

  return (
    <div className="pointer-events-none fixed bottom-9 left-1/2 z-50 -translate-x-1/2">
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            aria-live="polite"
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 6, opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center gap-2 rounded-lg border border-studio-border-strong bg-studio-surface px-3.5 py-1.5 text-xs font-medium text-studio-ink shadow-xl whitespace-nowrap"
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
            <span>{toast.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
