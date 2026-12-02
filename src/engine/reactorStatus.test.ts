import { describe, expect, it } from 'vitest';
import { REACTOR_PRESETS, createInitialState, type ReactorState } from './rk4Solver';
import { reactorStatus } from './reactorStatus';
import { SURROGATE_ENVELOPE } from './surrogateFeatures';

const preset = REACTOR_PRESETS.MODERN_PWR;

function withFuelTemp(fuelTempC: number): ReactorState {
  return { ...createInitialState(preset), fuelTempC };
}

describe('reactor status', () => {
  it('reports the nominal state as nominal', () => {
    expect(reactorStatus(preset, createInitialState(preset))).toBe('nominal');
  });

  it('reports caution at the documented fuel fraction', () => {
    const threshold = preset.statusThresholds.cautionFuelTempFraction * preset.coreDamageTempC;
    expect(reactorStatus(preset, withFuelTemp(threshold))).toBe('caution');
    expect(reactorStatus(preset, withFuelTemp(threshold - 1))).toBe('nominal');
  });

  it('reports critical at the documented fuel fraction', () => {
    const threshold = preset.statusThresholds.criticalFuelTempFraction * preset.coreDamageTempC;
    expect(reactorStatus(preset, withFuelTemp(threshold))).toBe('critical');
    expect(reactorStatus(preset, withFuelTemp(threshold - 1))).toBe('caution');
  });

  it('reports critical when the solver reports core damage', () => {
    const state: ReactorState = { ...withFuelTemp(2100), coreDamaged: true };
    expect(reactorStatus(preset, state)).toBe('critical');
  });

  it('reports caution at the documented excess reactivity', () => {
    const threshold = preset.statusThresholds.cautionReactivity;
    const state = { ...createInitialState(preset), reactivity: threshold };
    expect(reactorStatus(preset, state)).toBe('caution');
    expect(reactorStatus(preset, { ...state, reactivity: threshold - 1e-6 })).toBe('nominal');
  });

  it('does not report caution for a subcritical core', () => {
    expect(reactorStatus(preset, { ...createInitialState(preset), reactivity: -0.02 })).toBe('nominal');
  });

  it('reads the reactivity from the controls when they are given', () => {
    const state = createInitialState(preset);
    expect(reactorStatus(preset, state, { rodInsertion: 0, pumpFlowMultiplier: 1, scram: false })).toBe('nominal');
  });

  it('shares the critical fuel fraction with the surrogate envelope', () => {
    expect(preset.statusThresholds.criticalFuelTempFraction).toBe(SURROGATE_ENVELOPE.maxFuelTempFraction);
  });

  it('starts nominal in both architectures', () => {
    for (const architecture of Object.values(REACTOR_PRESETS)) {
      expect(reactorStatus(architecture, createInitialState(architecture))).toBe('nominal');
    }
  });
});
