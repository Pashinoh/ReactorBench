import { describe, expect, it } from 'vitest';
import presets from './reactorPresets.json';

type Preset = (typeof presets.architectures)[keyof typeof presets.architectures];

const REQUIRED_CONSTANTS = [
  'thermalPowerNominalW',
  'thermalToElectricEfficiency',
  'promptNeutronGenerationTimeS',
  'delayedNeutronFraction',
  'precursorDecayConstantPerS',
  'dopplerCoefficientPerC',
  'voidCoefficientPerFullVoid',
  'initialFuelTempC',
  'coolantInletTempC',
  'coolantNominalTempC',
  'coolantBoilTempC',
  'coolantDryoutTempC',
  'coreDamageTempC',
  'scramReactivity',
  'coreHeatTransferWPerK',
  'fuelHeatCapacityJPerK',
  'coolantHeatCapacityJPerK',
  'pumpMassFlowKgPerS',
  'coolantSpecificHeatJPerKgK',
  'rodReactivityAtFullInsertion',
  'backgroundNeutronPowerW',
] as const;

const architectures = Object.entries(presets.architectures) as [string, Preset][];

describe('reactor presets', () => {
  it('exposes every documented constant for both architectures', () => {
    for (const [id, preset] of architectures) {
      for (const key of REQUIRED_CONSTANTS) {
        expect(Number.isFinite(preset[key]), `${id}.${key} must be a finite number`).toBe(true);
      }
    }
  });

  it('gives the two architectures opposite void coefficients', () => {
    expect(presets.architectures.MODERN_PWR.voidCoefficientPerFullVoid).toBeLessThan(0);
    expect(presets.architectures.LEGACY_RBMK.voidCoefficientPerFullVoid).toBeGreaterThan(0);
  });

  it('satisfies the steady-state fuel and coolant balances', () => {
    for (const [id, preset] of architectures) {
      const fuelBalanceW = preset.coreHeatTransferWPerK * (preset.initialFuelTempC - preset.coolantNominalTempC);
      const coolantBalanceW =
        preset.pumpMassFlowKgPerS * preset.coolantSpecificHeatJPerKgK * (preset.coolantNominalTempC - preset.coolantInletTempC);
      expect(fuelBalanceW, `${id} fuel balance`).toBeCloseTo(preset.thermalPowerNominalW, -2);
      expect(coolantBalanceW, `${id} coolant balance`).toBeCloseTo(preset.thermalPowerNominalW, -2);
    }
  });

  it('keeps the nominal coolant temperature below the boiling point so the nominal void fraction is zero', () => {
    for (const [id, preset] of architectures) {
      expect(preset.coolantNominalTempC, `${id} nominal coolant temperature`).toBeLessThan(preset.coolantBoilTempC);
    }
  });

  it('derives the heat capacities from the documented time constants', () => {
    const expected: Record<string, { fuel: number; coolant: number }> = {
      MODERN_PWR: { fuel: 3.6, coolant: 16 },
      LEGACY_RBMK: { fuel: 1.2, coolant: 50 },
    };
    for (const [id, preset] of architectures) {
      const tau = expected[id];
      expect(preset.fuelHeatCapacityJPerK / preset.coreHeatTransferWPerK, `${id} fuel time constant`).toBeCloseTo(tau.fuel, 10);
      expect(preset.coolantHeatCapacityJPerK / preset.coreHeatTransferWPerK, `${id} coolant time constant`).toBeCloseTo(tau.coolant, 10);
    }
  });
});
