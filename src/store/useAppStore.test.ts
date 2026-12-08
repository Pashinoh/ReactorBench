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

describe('block placement', () => {
  beforeEach(() => {
    appStore.resetLayout();
  });

  it('places a new block at the given coordinates', () => {
    appStore.placeBlock('turbine-generator', 100, 100);
    const snap = appStore.getSnapshot();
    const tg = snap.placed.find((b) => b.kind === 'turbine-generator');
    expect(tg).toBeDefined();
    expect(tg!.x).toBe(100);
    expect(tg!.y).toBe(100);
  });

  it('places multiple blocks of the same kind with different ids', () => {
    appStore.placeBlock('reactor-core', 500, 500);
    const afterFirst = appStore.getSnapshot();
    const cores1 = afterFirst.placed.filter((b) => b.kind === 'reactor-core');
    expect(cores1.length).toBe(2);
    expect(cores1[0].id).not.toBe(cores1[1].id);

    appStore.placeBlock('reactor-core', 600, 600);
    const afterSecond = appStore.getSnapshot();
    const cores2 = afterSecond.placed.filter((b) => b.kind === 'reactor-core');
    expect(cores2.length).toBe(3);
    expect(cores2[2].id).not.toMatch(/block-reactor-core-\d+/.source);
  });

  it('snaps positions to the 20px grid', () => {
    appStore.placeBlock('turbine-generator', 123, 456);
    const block = appStore.getSnapshot().placed.find((b) => b.kind === 'turbine-generator');
    expect(block!.x).toBe(120);
    expect(block!.y).toBe(460);
  });

  it('nudges new block when drop cell is occupied', () => {
    // First remove the existing heat-sink to free up its cell
    const heatSink = appStore.getSnapshot().placed.find((b) => b.kind === 'heat-sink');
    appStore.removeBlock(heatSink!.id);

    // Place another heat-sink at a different position - should work without nudge
    appStore.placeBlock('heat-sink', 200, 200);
    let blocks = appStore.getSnapshot().placed.filter((b) => b.kind === 'heat-sink');
    expect(blocks.length).toBe(1);

    // Now place another heat-sink at the same cell - should nudge
    appStore.placeBlock('heat-sink', 200, 200);
    blocks = appStore.getSnapshot().placed.filter((b) => b.kind === 'heat-sink');
    expect(blocks.length).toBe(2);
    expect(blocks[1].x).not.toBe(200);
  });

  it('moves a dropped block a full block width when its cell is taken', () => {
    appStore.placeBlock('turbine-generator', 200, 200);
    appStore.placeBlock('turbine-generator', 200, 200);
    const blocks = appStore.getSnapshot().placed.filter((b) => b.kind === 'turbine-generator');
    expect(blocks[1].x).toBe(320);
    expect(blocks[1].y).toBe(200);
  });

  it('allows removal of individual block instances', () => {
    appStore.placeBlock('reactor-core', 500, 500);
    const before = appStore.getSnapshot().placed.filter((b) => b.kind === 'reactor-core');
    expect(before.length).toBe(2);

    const secondCore = before.find((b) => b.x === 500);
    appStore.removeBlock(secondCore!.id);

    const after = appStore.getSnapshot().placed.filter((b) => b.kind === 'reactor-core');
    expect(after.length).toBe(1);
    expect(after[0].id).toBe('block-reactor-core');
    expect(after[0].x).toBe(180);
  });
});
