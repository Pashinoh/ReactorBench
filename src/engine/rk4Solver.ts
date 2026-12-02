/**
 * Deterministic point-kinetics and lumped thermal model for ReactorBench.
 *
 * Pure TypeScript with no framework imports, so the same module runs in the
 * browser render loop, in Vitest, and later in the local MCP server unchanged.
 *
 * Units: watts, seconds, degrees Celsius, delta k/k. Temperature differences
 * in kelvin and degrees Celsius have the same magnitude, so no conversion is
 * applied to the heat-transfer terms.
 */

import presetsJson from '../data/reactorPresets.json';

export interface StatusThresholds {
  /** Fuel-temperature fraction of the damage threshold that raises the status to caution. */
  cautionFuelTempFraction: number;
  /** Fuel-temperature fraction of the damage threshold that raises the status to critical. */
  criticalFuelTempFraction: number;
  /** Positive excess reactivity that raises the status to caution. */
  cautionReactivity: number;
}

export interface ReactorPreset {
  id: string;
  label: string;
  thermalPowerNominalW: number;
  thermalToElectricEfficiency: number;
  promptNeutronGenerationTimeS: number;
  delayedNeutronFraction: number;
  precursorDecayConstantPerS: number;
  dopplerCoefficientPerC: number;
  voidCoefficientPerFullVoid: number;
  initialFuelTempC: number;
  coolantInletTempC: number;
  coolantNominalTempC: number;
  coolantBoilTempC: number;
  coolantDryoutTempC: number;
  coreDamageTempC: number;
  scramReactivity: number;
  coreHeatTransferWPerK: number;
  /** Lumped fuel time constant; fuelHeatCapacityJPerK = tauFuelS * coreHeatTransferWPerK. */
  tauFuelS: number;
  /** Lumped coolant time constant; coolantHeatCapacityJPerK = tauCoolantS * coreHeatTransferWPerK. */
  tauCoolantS: number;
  fuelHeatCapacityJPerK: number;
  coolantHeatCapacityJPerK: number;
  pumpMassFlowKgPerS: number;
  coolantSpecificHeatJPerKgK: number;
  rodReactivityAtFullInsertion: number;
  backgroundNeutronPowerW: number;
  statusThresholds: StatusThresholds;
}

export const REACTOR_PRESETS: Record<string, ReactorPreset> = presetsJson.architectures as Record<
  string,
  ReactorPreset
>;

export const DEFAULT_SUB_STEP_S = 5e-4;

export interface Controls {
  /** 0 = rods withdrawn, 1 = fully inserted. */
  rodInsertion: number;
  /** 0 = pump failed, 1 = nominal flow. */
  pumpFlowMultiplier: number;
  scram: boolean;
}

export const NOMINAL_CONTROLS: Controls = { rodInsertion: 0, pumpFlowMultiplier: 1, scram: false };

export interface ReactorState {
  timeS: number;
  thermalPowerW: number;
  precursor: number;
  fuelTempC: number;
  coolantTempC: number;
  reactivity: number;
  voidFraction: number;
  electricPowerW: number;
  energyJ: number;
  coreDamaged: boolean;
}

/** Void fraction of the coolant, clamped between the boiling and dryout points. */
export function voidFraction(preset: ReactorPreset, coolantTempC: number): number {
  if (coolantTempC <= preset.coolantBoilTempC) return 0;
  if (coolantTempC >= preset.coolantDryoutTempC) return 1;
  return (coolantTempC - preset.coolantBoilTempC) / (preset.coolantDryoutTempC - preset.coolantBoilTempC);
}

/** Total reactivity: rods + SCRAM + Doppler feedback + void feedback. */
export function totalReactivity(preset: ReactorPreset, state: ReactorState, controls: Controls): number {
  const rod = preset.rodReactivityAtFullInsertion * controls.rodInsertion;
  const scram = controls.scram ? preset.scramReactivity : 0;
  const doppler = preset.dopplerCoefficientPerC * (state.fuelTempC - preset.initialFuelTempC);
  const voidTerm = preset.voidCoefficientPerFullVoid * voidFraction(preset, state.coolantTempC);
  return rod + scram + doppler + voidTerm;
}

/** Fuel-temperature rate from the same energy balance the solver integrates. */
export function fuelTempRate(preset: ReactorPreset, state: ReactorState): number {
  const heatToCoolant = preset.coreHeatTransferWPerK * (state.fuelTempC - state.coolantTempC);
  return (state.thermalPowerW - heatToCoolant) / preset.fuelHeatCapacityJPerK;
}

/** Steady-state initial state: critical, at nominal power and temperature. */
export function createInitialState(preset: ReactorPreset): ReactorState {
  const power = preset.thermalPowerNominalW;
  const precursor =
    ((preset.delayedNeutronFraction / preset.promptNeutronGenerationTimeS) * power) /
    preset.precursorDecayConstantPerS;
  const state: ReactorState = {
    timeS: 0,
    thermalPowerW: power,
    precursor,
    fuelTempC: preset.initialFuelTempC,
    coolantTempC: preset.coolantNominalTempC,
    reactivity: 0,
    voidFraction: voidFraction(preset, preset.coolantNominalTempC),
    electricPowerW: power * preset.thermalToElectricEfficiency,
    energyJ: 0,
    coreDamaged: false,
  };
  state.reactivity = totalReactivity(preset, state, NOMINAL_CONTROLS);
  return state;
}

interface Derivatives {
  dPower: number;
  dPrecursor: number;
  dFuelTemp: number;
  dCoolantTemp: number;
}

function derivatives(preset: ReactorPreset, state: ReactorState, controls: Controls): Derivatives {
  const reactivity = totalReactivity(preset, state, controls);
  const heatToCoolant = preset.coreHeatTransferWPerK * (state.fuelTempC - state.coolantTempC);
  const pumpRemoval =
    controls.pumpFlowMultiplier *
    preset.pumpMassFlowKgPerS *
    preset.coolantSpecificHeatJPerKgK *
    (state.coolantTempC - preset.coolantInletTempC);
  return {
    dPower:
      ((reactivity - preset.delayedNeutronFraction) / preset.promptNeutronGenerationTimeS) * state.thermalPowerW +
      preset.precursorDecayConstantPerS * state.precursor,
    dPrecursor:
      (preset.delayedNeutronFraction / preset.promptNeutronGenerationTimeS) * state.thermalPowerW -
      preset.precursorDecayConstantPerS * state.precursor,
    dFuelTemp: fuelTempRate(preset, state),
    dCoolantTemp: (heatToCoolant - pumpRemoval) / preset.coolantHeatCapacityJPerK,
  };
}

function offsetState(state: ReactorState, k: Derivatives, dtS: number): ReactorState {
  return {
    ...state,
    thermalPowerW: state.thermalPowerW + k.dPower * dtS,
    precursor: state.precursor + k.dPrecursor * dtS,
    fuelTempC: state.fuelTempC + k.dFuelTemp * dtS,
    coolantTempC: state.coolantTempC + k.dCoolantTemp * dtS,
  };
}

/** One fixed-step RK4 integration step. */
export function step(
  state: ReactorState,
  preset: ReactorPreset,
  controls: Controls,
  dtS: number,
): ReactorState {
  const k1 = derivatives(preset, state, controls);
  const k2 = derivatives(preset, offsetState(state, k1, dtS / 2), controls);
  const k3 = derivatives(preset, offsetState(state, k2, dtS / 2), controls);
  const k4 = derivatives(preset, offsetState(state, k3, dtS), controls);

  const weight = dtS / 6;
  const thermalPowerW = Math.max(
    state.thermalPowerW + weight * (k1.dPower + 2 * k2.dPower + 2 * k3.dPower + k4.dPower),
    preset.backgroundNeutronPowerW,
  );
  const precursor = Math.max(
    state.precursor + weight * (k1.dPrecursor + 2 * k2.dPrecursor + 2 * k3.dPrecursor + k4.dPrecursor),
    0,
  );
  const fuelTempC =
    state.fuelTempC + weight * (k1.dFuelTemp + 2 * k2.dFuelTemp + 2 * k3.dFuelTemp + k4.dFuelTemp);
  const coolantTempC =
    state.coolantTempC + weight * (k1.dCoolantTemp + 2 * k2.dCoolantTemp + 2 * k3.dCoolantTemp + k4.dCoolantTemp);

  const next: ReactorState = {
    timeS: state.timeS + dtS,
    thermalPowerW,
    precursor,
    fuelTempC,
    coolantTempC,
    reactivity: 0,
    voidFraction: voidFraction(preset, coolantTempC),
    electricPowerW: thermalPowerW * preset.thermalToElectricEfficiency,
    energyJ: 0,
    coreDamaged: fuelTempC >= preset.coreDamageTempC,
  };
  next.energyJ = state.energyJ + ((state.electricPowerW + next.electricPowerW) / 2) * dtS;
  next.reactivity = totalReactivity(preset, next, controls);
  return next;
}

export interface SimulationOptions {
  durationS: number;
  sampleHz?: number;
  subStepS?: number;
  initial?: ReactorState;
}

/**
 * Advance the reactor by simulated seconds and return sampled states.
 * Simulation time is derived from the step index, never from wall-clock time,
 * so repeated runs are bit-identical.
 */
export function simulate(
  preset: ReactorPreset,
  controls: Controls,
  options: SimulationOptions,
): ReactorState[] {
  const subStepS = options.subStepS ?? DEFAULT_SUB_STEP_S;
  const sampleIntervalS = 1 / (options.sampleHz ?? 60);
  const totalSteps = Math.round(options.durationS / subStepS);

  let state = options.initial ?? createInitialState(preset);
  const samples: ReactorState[] = [{ ...state }];
  let stepIndex = 0;
  let sampleIndex = 1;

  while (stepIndex < totalSteps) {
    stepIndex += 1;
    state = step(state, preset, controls, subStepS);
    state = { ...state, timeS: stepIndex * subStepS };
    if (state.timeS + 1e-9 >= sampleIndex * sampleIntervalS) {
      samples.push({ ...state });
      sampleIndex += 1;
    }
  }
  return samples;
}
