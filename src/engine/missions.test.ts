import { describe, expect, it } from 'vitest';
import {
  GUIDED_MISSIONS,
  evaluateMissionProgress,
  findMission,
  type MissionContext,
} from './missions';

const BASE_CONTEXT: MissionContext = {
  presetId: 'MODERN_PWR',
  mode: 'workbench',
  status: 'nominal',
  closedCoolantLoop: true,
  rodControlConnected: true,
  gridConnected: true,
  pumpFailed: false,
  scram: false,
  thermalPowerMW: 3000,
  stabilityClass: 'D',
  windDirectionDeg: 270,
  inspectedPoint: false,
};

describe('guided missions', () => {
  it('ships three missions with three steps each', () => {
    expect(GUIDED_MISSIONS).toHaveLength(3);
    for (const mission of GUIDED_MISSIONS) {
      expect(mission.steps).toHaveLength(3);
    }
  });

  it('completes Mission 01 when loop, controls, grid, and nominal status hold', () => {
    const completed = evaluateMissionProgress('mission-closed-loop', BASE_CONTEXT, []);
    expect(completed).toEqual(['loop-closed', 'controls-grid-wired', 'nominal-steady']);
  });

  it('retains prior completed steps across preset switches in Mission 02', () => {
    const step1 = evaluateMissionProgress(
      'mission-inherent-safety',
      { ...BASE_CONTEXT, presetId: 'MODERN_PWR', pumpFailed: true, thermalPowerMW: 450 },
      [],
    );
    expect(step1).toEqual(['pwr-pump-fail']);

    const step2 = evaluateMissionProgress(
      'mission-inherent-safety',
      { ...BASE_CONTEXT, presetId: 'LEGACY_RBMK', pumpFailed: true, thermalPowerMW: 4200 },
      step1,
    );
    expect(step2).toEqual(['pwr-pump-fail', 'rbmk-pump-fail']);

    const step3 = evaluateMissionProgress(
      'mission-inherent-safety',
      { ...BASE_CONTEXT, presetId: 'LEGACY_RBMK', pumpFailed: true, scram: true, thermalPowerMW: 250 },
      step2,
    );
    expect(step3).toEqual(['pwr-pump-fail', 'rbmk-pump-fail', 'rbmk-scram']);
  });

  it('tracks Mission 03 weather and map click inspection', () => {
    const completed = evaluateMissionProgress(
      'mission-iaea-zoning',
      {
        ...BASE_CONTEXT,
        mode: 'impact',
        stabilityClass: 'F',
        windDirectionDeg: 180,
        inspectedPoint: true,
      },
      [],
    );
    expect(completed).toEqual(['open-impact-mode', 'set-class-f-wind', 'inspect-map-point']);
  });

  it('throws on an unknown mission id', () => {
    expect(() => findMission('not-a-mission' as never)).toThrow();
  });
});
