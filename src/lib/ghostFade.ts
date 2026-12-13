export interface GhostFadeState {
  isFocused: boolean;
  isHovered: boolean;
  isInteractionLocked: boolean;
  isFaded: boolean;
}

export type GhostFadeAction =
  | { type: 'FOCUS' }
  | { type: 'BLUR' }
  | { type: 'MOUSE_ENTER' }
  | { type: 'MOUSE_LEAVE' }
  | { type: 'LOCK_INTERACTION'; locked: boolean }
  | { type: 'SUMMON' }
  | { type: 'IDLE_TIMEOUT' };

export interface GhostFadeConfig {
  enabled: boolean;
  inactiveOpacity: number;
  delayMs: number;
}

export const INITIAL_GHOST_FADE_STATE: GhostFadeState = {
  isFocused: true,
  isHovered: false,
  isInteractionLocked: false,
  isFaded: false,
};

/**
 * Pure finite-state reducer controlling Ghost Mode opacity transitions.
 */
export function ghostFadeReducer(
  state: GhostFadeState,
  action: GhostFadeAction,
): GhostFadeState {
  switch (action.type) {
    case 'FOCUS':
      return {
        ...state,
        isFocused: true,
        isFaded: false,
      };
    case 'BLUR':
      return {
        ...state,
        isFocused: false,
      };
    case 'MOUSE_ENTER':
      return {
        ...state,
        isHovered: true,
        isFaded: false,
      };
    case 'MOUSE_LEAVE':
      return {
        ...state,
        isHovered: false,
      };
    case 'LOCK_INTERACTION':
      return {
        ...state,
        isInteractionLocked: action.locked,
        isFaded: action.locked ? false : state.isFaded,
      };
    case 'SUMMON':
      return {
        ...state,
        isFocused: true,
        isFaded: false,
      };
    case 'IDLE_TIMEOUT':
      if (state.isFocused || state.isHovered || state.isInteractionLocked) {
        return state;
      }
      return {
        ...state,
        isFaded: true,
      };
  }
}

/**
 * Returns true when an idle countdown timer should be armed to fade the HUD.
 */
export function shouldScheduleFadeTimer(state: GhostFadeState, enabled: boolean): boolean {
  return (
    enabled &&
    !state.isFocused &&
    !state.isHovered &&
    !state.isInteractionLocked &&
    !state.isFaded
  );
}

/**
 * Computes root HUD opacity in [0.1, 1.0].
 */
export function computeHudOpacity(
  state: GhostFadeState,
  enabled: boolean,
  inactiveOpacity: number,
): number {
  if (!enabled || !state.isFaded) {
    return 1.0;
  }
  const safe = Number.isFinite(inactiveOpacity) ? inactiveOpacity : 0.25;
  return Math.min(0.95, Math.max(0.1, safe));
}

/**
 * Computes CSS opacity transition duration in milliseconds:
 * - 0ms when prefers-reduced-motion is active
 * - 100ms (< 120ms budget) on wake-up to full opacity
 * - 320ms smooth fade-out when entering Ghost Mode
 */
export function computeFadeTransitionMs(isFaded: boolean, prefersReducedMotion: boolean): number {
  if (prefersReducedMotion) return 0;
  return isFaded ? 320 : 100;
}
