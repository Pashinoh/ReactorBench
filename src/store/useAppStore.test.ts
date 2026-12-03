/**
 * Tests for the workbench store's mode and release scenario state.
 *
 * The store is a module-level singleton, so every test restores the defaults it
 * touches before it runs.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { appStore } from './useAppStore';
import { DEFAULT_RELEASE_SCENARIO } from '../engine/plumeField';

describe('work mode', () => {
  beforeEach(() => {
    appStore.setMode('workbench');
  });

  it('starts in the workbench mode', () => {
    expect(appStore.getSnapshot().mode).toBe('workbench');
  });

  it('switches to the impact mode', () => {
    appStore.setMode('impact');
    expect(appStore.getSnapshot().mode).toBe('impact');
  });

  it('keeps the mode when the same mode is set again', () => {
    appStore.setMode('impact');
    appStore.setMode('impact');
    expect(appStore.getSnapshot().mode).toBe('impact');
  });
});

describe('release scenario', () => {
  beforeEach(() => {
    appStore.updateScenario({ ...DEFAULT_RELEASE_SCENARIO });
  });

  it('starts from the documented defaults', () => {
    expect(appStore.getSnapshot().scenario).toEqual(DEFAULT_RELEASE_SCENARIO);
  });

  it('updates the wind and the stability class', () => {
    appStore.updateScenario({ windSpeedMs: 9, stabilityClass: 'F' });

    const { scenario } = appStore.getSnapshot();
    expect(scenario.windSpeedMs).toBe(9);
    expect(scenario.stabilityClass).toBe('F');
    expect(scenario.releaseHeightM).toBe(DEFAULT_RELEASE_SCENARIO.releaseHeightM);
  });

  it('keeps the scenario when the workbench is rebuilt', () => {
    appStore.updateScenario({ releaseRateBq: 1.2e10 });
    appStore.resetLayout();

    expect(appStore.getSnapshot().scenario.releaseRateBq).toBe(1.2e10);
  });
});
