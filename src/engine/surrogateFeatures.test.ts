import { describe, expect, it } from 'vitest';
import { NOMINAL_CONTROLS, REACTOR_PRESETS, createInitialState } from './rk4Solver';
import {
  SURROGATE_COOLANT_SCALE_C,
  SURROGATE_ENVELOPE,
  surrogateFeatures,
} from './surrogateFeatures';

describe('surrogate feature contract', () => {
  it('normalises the nominal state against the preset and envelope references', () => {
    const preset = REACTOR_PRESETS.MODERN_PWR;
    const state = createInitialState(preset);
    const features = surrogateFeatures(preset, state, NOMINAL_CONTROLS);

    // Nominal power sits at half of the envelope bound, the fuel temperature at
    // its fraction of the damage threshold, and the steady state carries neither
    // reactivity nor fuel-temperature rate.
    expect(features[3]).toBeCloseTo(1 / SURROGATE_ENVELOPE.maxPowerFactor, 12);
    expect(features[4]).toBeCloseTo(preset.initialFuelTempC / preset.coreDamageTempC, 12);
    expect(features[5]).toBeCloseTo(preset.coolantNominalTempC / SURROGATE_COOLANT_SCALE_C, 12);
    expect(features[6]).toBeCloseTo(0, 12);
    expect(features[7]).toBeCloseTo(0, 9);
  });
});
