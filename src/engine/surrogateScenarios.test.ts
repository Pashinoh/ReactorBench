import { describe, expect, it } from 'vitest';
import { REACTOR_PRESETS, createInitialState, step } from './rk4Solver';
import {
  SURROGATE_SUB_STEP_S,
  drawSurrogateControls,
  drawSurrogatePreConditionS,
  integrateState,
  insideEnvelope,
  mulberry32,
} from './surrogateScenarios';

describe('surrogate scenario sampling', () => {
  it('draws the same sequence for the same seed', () => {
    const first = mulberry32(20261128);
    const second = mulberry32(20261128);
    const other = mulberry32(20261129);

    const firstDraws = Array.from({ length: 8 }, () => first());
    const secondDraws = Array.from({ length: 8 }, () => second());
    const otherDraws = Array.from({ length: 8 }, () => other());

    expect(firstDraws).toEqual(secondDraws);
    expect(firstDraws).not.toEqual(otherDraws);
    expect(firstDraws.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  it('keeps the documented scenario mixture', () => {
    const random = mulberry32(7);
    const draws = Array.from({ length: 2000 }, () => drawSurrogateControls(random));

    // Half the rod draws stay below 0.2, the rest span the full range.
    const lowRodShare = draws.filter((controls) => controls.rodInsertion <= 0.2).length / draws.length;
    expect(lowRodShare).toBeGreaterThan(0.4);
    expect(lowRodShare).toBeLessThan(0.6);

    // 60 percent of the pump draws run above 0.4 flow.
    const highFlowShare =
      draws.filter((controls) => controls.pumpFlowMultiplier >= 0.4).length / draws.length;
    expect(highFlowShare).toBeGreaterThan(0.5);
    expect(highFlowShare).toBeLessThan(0.7);

    const scramShare = draws.filter((controls) => controls.scram).length / draws.length;
    expect(scramShare).toBeGreaterThan(0.01);
    expect(scramShare).toBeLessThan(0.05);

    expect(draws.every((controls) => controls.rodInsertion >= 0 && controls.rodInsertion <= 1)).toBe(
      true,
    );
    expect(
      draws.every((controls) => controls.pumpFlowMultiplier >= 0 && controls.pumpFlowMultiplier <= 1),
    ).toBe(true);
  });

  it('samples half of the scenarios inside the fast transient', () => {
    const random = mulberry32(11);
    const draws = Array.from({ length: 2000 }, () => drawSurrogatePreConditionS(random));

    const transientShare = draws.filter((seconds) => seconds <= 2).length / draws.length;
    expect(transientShare).toBeGreaterThan(0.4);
    expect(transientShare).toBeLessThan(0.6);
    expect(draws.every((seconds) => seconds >= 0 && seconds <= 60)).toBe(true);
  });

  it('integrates exactly like a manual step loop', () => {
    const preset = REACTOR_PRESETS.MODERN_PWR;
    const controls = { rodInsertion: 0.3, pumpFlowMultiplier: 0.8, scram: false };
    const start = createInitialState(preset);

    const integrated = integrateState(preset, controls, start, 0.5);

    let manual = start;
    for (let index = 0; index < Math.round(0.5 / SURROGATE_SUB_STEP_S); index += 1) {
      manual = step(manual, preset, controls, SURROGATE_SUB_STEP_S);
    }

    expect(integrated.fuelTempC).toBe(manual.fuelTempC);
    expect(integrated.thermalPowerW).toBe(manual.thermalPowerW);
    expect(integrated.timeS).toBe(manual.timeS);
  });

  it('accepts a nominal sample and rejects one past the fuel-temperature envelope', () => {
    const preset = REACTOR_PRESETS.MODERN_PWR;
    const nominal = createInitialState(preset);

    expect(insideEnvelope(preset, nominal, nominal.fuelTempC)).toBe(true);
    expect(insideEnvelope(preset, nominal, preset.coreDamageTempC + 1)).toBe(false);
  });
});
