import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INITIAL_GHOST_FADE_STATE,
  computeFadeTransitionMs,
  computeHudOpacity,
  ghostFadeReducer,
  shouldScheduleFadeTimer,
  type GhostFadeAction,
  type GhostFadeState,
} from '../lib/ghostFade';

function applyActions(
  initial: GhostFadeState,
  actions: readonly GhostFadeAction[],
): GhostFadeState {
  return actions.reduce(ghostFadeReducer, initial);
}

describe('Ghost Fade state machine & opacity controller', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fades to configured inactive opacity after blur + delay and wakes immediately on focus/hover/summon', () => {
    vi.useFakeTimers();

    let state = INITIAL_GHOST_FADE_STATE;
    expect(computeHudOpacity(state, true, 0.25)).toBe(1.0);
    expect(shouldScheduleFadeTimer(state, true)).toBe(false);

    // Window loses focus -> idle timer must be armed.
    state = ghostFadeReducer(state, { type: 'BLUR' });
    expect(state.isFaded).toBe(false);
    expect(shouldScheduleFadeTimer(state, true)).toBe(true);

    const delayMs = 4000;
    const timer = setTimeout(() => {
      state = ghostFadeReducer(state, { type: 'IDLE_TIMEOUT' });
    }, delayMs);

    vi.advanceTimersByTime(3999);
    expect(state.isFaded).toBe(false);
    expect(computeHudOpacity(state, true, 0.25)).toBe(1.0);

    vi.advanceTimersByTime(1);
    expect(state.isFaded).toBe(true);
    expect(computeHudOpacity(state, true, 0.25)).toBe(0.25);
    expect(computeFadeTransitionMs(state.isFaded, false)).toBe(320);

    clearTimeout(timer);

    // Hover immediately wakes HUD to full opacity (< 120ms budget).
    const hovered = ghostFadeReducer(state, { type: 'MOUSE_ENTER' });
    expect(hovered.isFaded).toBe(false);
    expect(computeHudOpacity(hovered, true, 0.25)).toBe(1.0);
    expect(computeFadeTransitionMs(hovered.isFaded, false)).toBe(100);

    // Focus also wakes immediately.
    const focused = ghostFadeReducer(state, { type: 'FOCUS' });
    expect(focused.isFaded).toBe(false);
    expect(focused.isFocused).toBe(true);

    // Global shortcut SUMMON wakes immediately and restores focus flag.
    const summoned = ghostFadeReducer(state, { type: 'SUMMON' });
    expect(summoned.isFaded).toBe(false);
    expect(summoned.isFocused).toBe(true);
    expect(computeHudOpacity(summoned, true, 0.25)).toBe(1.0);
  });

  it('strictly blocks auto-fade while interaction lock is active (popover, settings, typing, or slider drag)', () => {
    const blurred = ghostFadeReducer(INITIAL_GHOST_FADE_STATE, { type: 'BLUR' });
    const locked = ghostFadeReducer(blurred, { type: 'LOCK_INTERACTION', locked: true });

    expect(shouldScheduleFadeTimer(locked, true)).toBe(false);

    // Even if a stale IDLE_TIMEOUT fires while locked, state must refuse to fade.
    const afterTimeout = ghostFadeReducer(locked, { type: 'IDLE_TIMEOUT' });
    expect(afterTimeout.isFaded).toBe(false);
    expect(computeHudOpacity(afterTimeout, true, 0.2)).toBe(1.0);

    // Engaging interaction lock while already faded wakes HUD immediately.
    const alreadyFaded = applyActions(INITIAL_GHOST_FADE_STATE, [
      { type: 'BLUR' },
      { type: 'IDLE_TIMEOUT' },
    ]);
    expect(alreadyFaded.isFaded).toBe(true);

    const wokenByLock = ghostFadeReducer(alreadyFaded, {
      type: 'LOCK_INTERACTION',
      locked: true,
    });
    expect(wokenByLock.isFaded).toBe(false);

    // Releasing lock while still blurred and unhovered re-enables scheduling.
    const unlocked = ghostFadeReducer(wokenByLock, {
      type: 'LOCK_INTERACTION',
      locked: false,
    });
    expect(shouldScheduleFadeTimer(unlocked, true)).toBe(true);

    const fadedAgain = ghostFadeReducer(unlocked, { type: 'IDLE_TIMEOUT' });
    expect(fadedAgain.isFaded).toBe(true);
  });

  it('never fades while hovered or when ghost fade feature is disabled', () => {
    const blurredButHovered = applyActions(INITIAL_GHOST_FADE_STATE, [
      { type: 'MOUSE_ENTER' },
      { type: 'BLUR' },
      { type: 'IDLE_TIMEOUT' },
    ]);
    expect(blurredButHovered.isFaded).toBe(false);
    expect(shouldScheduleFadeTimer(blurredButHovered, true)).toBe(false);

    // Leaving hover while blurred allows scheduling.
    const unhovered = ghostFadeReducer(blurredButHovered, { type: 'MOUSE_LEAVE' });
    expect(shouldScheduleFadeTimer(unhovered, true)).toBe(true);
    expect(shouldScheduleFadeTimer(unhovered, false)).toBe(false);

    // Disabled Ghost Fade forces opacity 1.0 even if internal state is faded.
    const faded = ghostFadeReducer(unhovered, { type: 'IDLE_TIMEOUT' });
    expect(computeHudOpacity(faded, false, 0.2)).toBe(1.0);
  });

  it('clamps inactive opacity to [0.1, 0.95] and honors prefers-reduced-motion', () => {
    const faded = applyActions(INITIAL_GHOST_FADE_STATE, [
      { type: 'BLUR' },
      { type: 'IDLE_TIMEOUT' },
    ]);

    expect(computeHudOpacity(faded, true, 0.01)).toBe(0.1);
    expect(computeHudOpacity(faded, true, 1.5)).toBe(0.95);
    expect(computeHudOpacity(faded, true, Number.NaN)).toBe(0.25);

    expect(computeFadeTransitionMs(true, true)).toBe(0);
    expect(computeFadeTransitionMs(false, true)).toBe(0);
    expect(computeFadeTransitionMs(true, false)).toBe(320);
    expect(computeFadeTransitionMs(false, false)).toBe(100);
  });
});
