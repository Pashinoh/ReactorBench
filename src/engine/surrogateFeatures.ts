/**
 * Feature contract of the neural surrogate.
 *
 * The dataset generator and the client-side predictor both build their input
 * vector here, so training and inference can never drift apart.
 */

import {
  fuelTempRate,
  totalReactivity,
  type Controls,
  type ReactorPreset,
  type ReactorState,
} from './rk4Solver';

export const SURROGATE_FEATURE_NAMES = [
  'archFlag',
  'rodPosition',
  'pumpFlow',
  'thermalPowerNorm',
  'fuelTempNorm',
  'coolantTempNorm',
  'reactivityNorm',
  'dFuelTempDtNorm',
] as const;

/** Seconds ahead that the surrogate predicts the fuel temperature for. */
export const SURROGATE_LABEL_HORIZON_S = 10;
/** Seconds the time-to-threshold label looks ahead; -1 means the threshold is not reached. */
export const SURROGATE_THRESHOLD_HORIZON_S = 30;

/**
 * Operating envelope of the surrogate. Outside it the mapping from eight
 * features to a ten-second-ahead outcome is too steep for this network size, so
 * the dataset skips those samples and the OOD detector is what covers them.
 */
export const SURROGATE_ENVELOPE = {
  maxFuelTempFraction: 0.8,
  maxFuelTempRateCPerS: 200,
  maxPowerFactor: 2,
} as const;

/** Coolant-temperature input scale; above the dryout temperature of both architectures. */
export const SURROGATE_COOLANT_SCALE_C = 500;

/**
 * The eight normalised inputs of the surrogate, in the documented order.
 *
 * Every scale comes from the preset or the envelope, so retuning a reactor
 * constant cannot silently move the features away from the training set.
 */
export function surrogateFeatures(
  preset: ReactorPreset,
  state: ReactorState,
  controls: Controls,
): number[] {
  return [
    preset.id === 'LEGACY_RBMK' ? 1 : 0,
    controls.rodInsertion,
    controls.pumpFlowMultiplier,
    state.thermalPowerW / (SURROGATE_ENVELOPE.maxPowerFactor * preset.thermalPowerNominalW),
    state.fuelTempC / preset.coreDamageTempC,
    state.coolantTempC / SURROGATE_COOLANT_SCALE_C,
    totalReactivity(preset, state, controls) / Math.abs(preset.rodReactivityAtFullInsertion),
    fuelTempRate(preset, state) / SURROGATE_ENVELOPE.maxFuelTempRateCPerS,
  ];
}
