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

describe('guided missions and safety payload', () => {
  beforeEach(() => {
    appStore.startMission(null);
    appStore.updateScenario({ ...DEFAULT_RELEASE_SCENARIO });
  });

  it('initialises and tracks mission progress on the store', () => {
    appStore.startMission('mission-iaea-zoning');
    expect(appStore.getSnapshot().activeMissionId).toBe('mission-iaea-zoning');
    expect(appStore.getSnapshot().mode).toBe('impact');
    expect(appStore.getSnapshot().completedMissionStepIds).toEqual(['open-impact-mode']);

    appStore.updateScenario({ stabilityClass: 'F', windDirectionDeg: 90 });
    appStore.markImpactPointInspected();

    expect(appStore.getSnapshot().completedMissionStepIds).toEqual([
      'open-impact-mode',
      'set-class-f-wind',
      'inspect-map-point',
    ]);
  });

  it('builds a grounded safety payload reflecting current store state', () => {
    appStore.startMission('mission-closed-loop');
    const payload = appStore.buildCurrentSafetyPayload();
    expect(payload.reactorArchitecture).toBe('MODERN_PWR');
    expect(payload.solverStatus).toBe('nominal');
    expect(payload.telemetry.closedCoolantLoop).toBe(true);
  });

  it('exports and applies a shared configuration cleanly', () => {
    appStore.startMission('mission-closed-loop');
    appStore.setPreset('LEGACY_RBMK');
    appStore.setMode('impact');
    appStore.updateScenario({ stabilityClass: 'F', windDirectionDeg: 135 });
    const exported = appStore.exportShareConfig();

    appStore.resetLayout();
    appStore.setPreset('MODERN_PWR');
    appStore.setMode('workbench');

    appStore.applySharedConfig(exported);
    const snap = appStore.getSnapshot();
    expect(snap.presetId).toBe('LEGACY_RBMK');
    expect(snap.mode).toBe('impact');
    expect(snap.scenario.stabilityClass).toBe('F');
    expect(snap.scenario.windDirectionDeg).toBe(135);
    expect(snap.deliveredEnergyJ).toBe(0);
  });

  it('resets active faults and simulation state via resetSimulation', () => {
    appStore.togglePumpFailed();
    appStore.toggleHeatSinkDisconnected();
    appStore.toggleScram();
    expect(appStore.getSnapshot().userControls.pumpFailed).toBe(true);

    appStore.resetSimulation();
    const snap = appStore.getSnapshot();
    expect(snap.userControls.pumpFailed).toBe(false);
    expect(snap.userControls.heatSinkDisconnected).toBe(false);
    expect(snap.userControls.scram).toBe(false);
    expect(snap.telemetry.timeS).toBe(0);
  });
});
