/**
 * Scenario sampling shared by the training dataset generator and the MCP
 * validation tool, so both measure the surrogate on one distribution.
 *
 * Pure functions only: the random source is a seeded PRNG, never Math.random(),
 * so a seed alone determines every draw.
 */

import { fuelTempRate, step, type Controls, type ReactorPreset, type ReactorState } from './rk4Solver';
import { SURROGATE_ENVELOPE } from './surrogateFeatures';

/** Sub-step used while integrating a scenario; the labels must match training. */
export const SURROGATE_SUB_STEP_S = 0.001;

/** Deterministic PRNG: the dataset must be reproducible from its seed alone. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Scenario draws are mixed rather than uniform: a uniform rod insertion leaves
 * the reactor subcritical from t=0, so almost every sample would be a collapsed
 * core. The mixture keeps a broad spread while still covering power excursions.
 */
export function drawSurrogateControls(random: () => number): Controls {
  const rodInsertion = random() < 0.5 ? random() : random() * 0.2;
  const pumpFlowMultiplier = random() < 0.6 ? 0.4 + random() * 0.6 : random() * 0.4;
  return { rodInsertion, pumpFlowMultiplier, scram: random() < 0.03 };
}

/** Half the scenarios are sampled inside the fast transient, half after it. */
export function drawSurrogatePreConditionS(random: () => number): number {
  return random() < 0.5 ? random() * 2 : random() * 60;
}

/** Runs the shipped solver forward and returns the resulting state. */
export function integrateState(
  preset: ReactorPreset,
  controls: Controls,
  state: ReactorState,
  durationS: number,
  subStepS: number = SURROGATE_SUB_STEP_S,
): ReactorState {
  const steps = Math.round(durationS / subStepS);
  let current = state;
  for (let index = 0; index < steps; index += 1) {
    current = step(current, preset, controls, subStepS);
  }
  return current;
}

/**
 * Whether a sample sits inside the surrogate's operating envelope.
 *
 * The dataset generator skips samples outside it, so the validator has to skip
 * them too: measuring accuracy outside the envelope would score the network on
 * inputs it was never trained for.
 */
export function insideEnvelope(
  preset: ReactorPreset,
  state: ReactorState,
  labelFuelTempC: number,
): boolean {
  return (
    state.fuelTempC <= SURROGATE_ENVELOPE.maxFuelTempFraction * preset.coreDamageTempC &&
    Math.abs(fuelTempRate(preset, state)) <= SURROGATE_ENVELOPE.maxFuelTempRateCPerS &&
    state.thermalPowerW <= SURROGATE_ENVELOPE.maxPowerFactor * preset.thermalPowerNominalW &&
    labelFuelTempC < preset.coreDamageTempC
  );
}
