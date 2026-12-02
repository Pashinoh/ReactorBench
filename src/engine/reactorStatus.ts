/**
 * Solver-derived safety status.
 *
 * The deterministic solver decides safety; the neural surrogate only advises.
 * The thresholds live in the preset file, so a physical constant and the
 * status limit that depends on it move together.
 */

import { totalReactivity, type Controls, type ReactorPreset, type ReactorState } from './rk4Solver';

export type SafetyStatus = 'nominal' | 'caution' | 'critical';

/**
 * Status of a reactor state.
 *
 * Critical wins over caution, and caution over nominal. Only positive excess
 * reactivity raises the status: a subcritical core is shutting down, not in
 * danger.
 */
export function reactorStatus(
  preset: ReactorPreset,
  state: ReactorState,
  controls?: Controls,
): SafetyStatus {
  const { cautionFuelTempFraction, criticalFuelTempFraction, cautionReactivity } = preset.statusThresholds;

  if (state.coreDamaged || state.fuelTempC >= criticalFuelTempFraction * preset.coreDamageTempC) {
    return 'critical';
  }
  if (state.fuelTempC >= cautionFuelTempFraction * preset.coreDamageTempC) {
    return 'caution';
  }
  const reactivity = controls ? totalReactivity(preset, state, controls) : state.reactivity;
  if (reactivity >= cautionReactivity) {
    return 'caution';
  }
  return 'nominal';
}
