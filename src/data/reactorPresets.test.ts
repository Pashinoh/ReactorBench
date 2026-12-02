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
  'tauFuelS',
  'tauCoolantS',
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
    for (const [id, preset] of architectures) {
      expect(preset.tauFuelS, `${id} fuel time constant`).toBeGreaterThan(0);
      expect(preset.tauCoolantS, `${id} coolant time constant`).toBeGreaterThan(0);
      expect(preset.fuelHeatCapacityJPerK, `${id} fuel heat capacity`).toBeCloseTo(
        preset.tauFuelS * preset.coreHeatTransferWPerK,
        6,
      );
      expect(preset.coolantHeatCapacityJPerK, `${id} coolant heat capacity`).toBeCloseTo(
        preset.tauCoolantS * preset.coreHeatTransferWPerK,
        6,
      );
    }
  });

  it('documents usable status thresholds for every architecture', () => {
    for (const [id, preset] of architectures) {
      const thresholds = preset.statusThresholds;
      expect(Number.isFinite(thresholds.cautionFuelTempFraction), `${id} caution fuel fraction`).toBe(true);
      expect(Number.isFinite(thresholds.criticalFuelTempFraction), `${id} critical fuel fraction`).toBe(true);
      expect(Number.isFinite(thresholds.cautionReactivity), `${id} caution reactivity`).toBe(true);
      expect(thresholds.cautionFuelTempFraction).toBeGreaterThan(0);
      expect(thresholds.cautionFuelTempFraction).toBeLessThan(thresholds.criticalFuelTempFraction);
      expect(thresholds.criticalFuelTempFraction).toBeLessThanOrEqual(1);
      expect(thresholds.cautionReactivity).toBeGreaterThan(0);
      expect(thresholds.cautionReactivity).toBeLessThan(preset.delayedNeutronFraction);
    }
  });
});
