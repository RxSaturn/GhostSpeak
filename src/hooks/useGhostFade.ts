import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  INITIAL_GHOST_FADE_STATE,
  computeFadeTransitionMs,
  computeHudOpacity,
  ghostFadeReducer,
  shouldScheduleFadeTimer,
} from '../lib/ghostFade';
import { tauriApi } from '../lib/tauri';

export interface UseGhostFadeOptions {
  enabled: boolean;
  delaySec: number;
  inactiveOpacity: number;
  onSummon?: () => void;
}

export interface UseGhostFadeResult {
  opacity: number;
  transitionMs: number;
  isFaded: boolean;
  isFocused: boolean;
  setInteractionLock: (locked: boolean) => void;
  wakeNow: () => void;
  containerHandlers: {
    onMouseEnter: () => void;
    onMouseLeave: () => void;
  };
}

function readReducedMotionPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useGhostFade({
  enabled,
  delaySec,
  inactiveOpacity,
  onSummon,
}: UseGhostFadeOptions): UseGhostFadeResult {
  const [state, dispatch] = useReducer(ghostFadeReducer, INITIAL_GHOST_FADE_STATE);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    readReducedMotionPreference,
  );

  const onSummonRef = useRef(onSummon);
  useEffect(() => {
    onSummonRef.current = onSummon;
  }, [onSummon]);

  // Listen to OS reduced motion preference changes.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    media.addEventListener('change', onChange);
    return () => {
      media.removeEventListener('change', onChange);
    };
  }, []);

  // Track native Tauri window focus changes + global shortcut summon events.
  useEffect(() => {
    let unlistenFocus: (() => void) | null = null;
    let unlistenSummon: (() => void) | null = null;
    let disposed = false;

    void (async () => {
      try {
        const stopFocus = await tauriApi.onWindowFocusChanged((focused) => {
          dispatch({ type: focused ? 'FOCUS' : 'BLUR' });
        });
        if (disposed) {
          stopFocus();
        } else {
          unlistenFocus = stopFocus;
        }
      } catch {
        // Fallback listeners handled below if needed.
      }

      try {
        const stopSummon = await tauriApi.listenEvent('hud-summoned', () => {
          dispatch({ type: 'SUMMON' });
          onSummonRef.current?.();
        });
        if (disposed) {
          stopSummon();
        } else {
          unlistenSummon = stopSummon;
        }
      } catch {
        // Ignore outside Tauri runtime.
      }
    })();

    return () => {
      disposed = true;
      unlistenFocus?.();
      unlistenSummon?.();
    };
  }, []);

  // Arm idle fade timer whenever window is blurred, unhovered, unlocked, and not yet faded.
  useEffect(() => {
    if (!shouldScheduleFadeTimer(state, enabled)) {
      return;
    }

    const delayMs = Math.max(500, Math.round(delaySec * 1000));
    const timer = setTimeout(() => {
      dispatch({ type: 'IDLE_TIMEOUT' });
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [state, enabled, delaySec]);

  const setInteractionLock = useCallback((locked: boolean) => {
    dispatch({ type: 'LOCK_INTERACTION', locked });
  }, []);

  const wakeNow = useCallback(() => {
    dispatch({ type: 'SUMMON' });
  }, []);

  const onMouseEnter = useCallback(() => {
    dispatch({ type: 'MOUSE_ENTER' });
  }, []);

  const onMouseLeave = useCallback(() => {
    dispatch({ type: 'MOUSE_LEAVE' });
  }, []);

  const opacity = computeHudOpacity(state, enabled, inactiveOpacity);
  const transitionMs = computeFadeTransitionMs(state.isFaded && enabled, prefersReducedMotion);

  return {
    opacity,
    transitionMs,
    isFaded: state.isFaded && enabled,
    isFocused: state.isFocused,
    setInteractionLock,
    wakeNow,
    containerHandlers: {
      onMouseEnter,
      onMouseLeave,
    },
  };
}
