/**
 * Pure TypeScript grounding, deterministic fallback, demo cache, and JSON
 * response parser for the Layer 2 Safety Analyst.
 *
 * No React, DOM, Node, network fetch, wall-clock time, or randomness is
 * permitted here. The RK4 solver remains the sole authority on safety status.
 */

import type { HazardZone, StabilityClass } from './gaussianPlume';
import type { SurrogatePrediction } from './neuralPredictor';
import type { SafetyStatus } from './reactorStatus';
import type { ReactorPreset } from './rk4Solver';
import type { TopologyEvaluation, UserControls } from './topologyEvaluator';
import type { PlumeScenario } from './plumeField';

export type SafetyBriefSource =
  | 'demo-cache'
  | 'gemini-byok'
  | 'groq-byok'
  | 'gemini-proxy'
  | 'groq-proxy'
  | 'offline-fallback';

export interface SafetyBrief {
  incidentDiagnosis: string;
  designComparisonNote: string;
  iaeaEmergencyBrief: {
    priorityAction: string;
    shelteringAndKI: string;
  };
  source: SafetyBriefSource;
  modelLabel: string;
  fallbackReason?: string;
}

export interface SafetyGroundingPayload {
  reactorArchitecture: string;
  reactorLabel: string;
  solverStatus: SafetyStatus;
  eventTrigger: string;
  telemetry: {
    timeS: number;
    thermalPowerMW: number;
    electricPowerMW: number;
    fuelTempC: number;
    coolantTempC: number;
    voidFraction: number;
    voidCoefficientAlphaV: number;
    totalReactivityDeltaK: number;
    closedCoolantLoop: boolean;
    rodControlConnected: boolean;
    gridConnected: boolean;
  };
  neuralSurrogate: {
    predictedFuelTemp10sC: number | null;
    timeToThresholdSec: number | null;
    recommendedRodInsertion: number | null;
    confidenceScore: number | null;
    oodScore: number | null;
    outOfDistribution: boolean;
  };
  weather: {
    releaseRateBq: number;
    releaseHeightM: number;
    windSpeedMs: number;
    windDirectionDeg: number;
    pasquillStabilityClass: StabilityClass;
    peakDoseRateMsVPerHour: number;
    peakZone: HazardZone;
    peakDownwindKm: number;
  };
}

export interface SafetyPayloadInput {
  preset: ReactorPreset;
  status: SafetyStatus;
  telemetry: {
    timeS: number;
    thermalPowerW: number;
    electricPowerW: number;
    fuelTempC: number;
    coolantTempC: number;
    voidFraction: number;
    reactivity: number;
  };
  prediction: SurrogatePrediction | null;
  userControls: UserControls;
  topology: TopologyEvaluation;
  scenario: PlumeScenario;
  peakPlume: {
    doseRateMsVPerHour: number;
    zone: HazardZone;
    downwindDistanceM: number;
  };
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function inferEventTrigger(
  userControls: UserControls,
  topology: TopologyEvaluation,
  status: SafetyStatus,
): string {
  if (userControls.scram) return 'SCRAM_ENGAGED';
  if (userControls.pumpFailed) return 'PUMP_FAILURE';
  if (userControls.heatSinkDisconnected) return 'HEAT_SINK_DISCONNECTED';
  if (!topology.closedCoolantLoop) return 'OPEN_COOLANT_LOOP';
  if (!topology.rodControlConnected) return 'ROD_CONTROL_OFFLINE';
  if (status !== 'nominal') return 'THERMAL_OR_REACTIVITY_TRANSIENT';
  return 'STEADY_STATE_OPERATION';
}

/** Build the grounded telemetry JSON snapshot sent to the Safety Analyst. */
export function buildSafetyPayload(input: SafetyPayloadInput): SafetyGroundingPayload {
  const { preset, status, telemetry, prediction, userControls, topology, scenario, peakPlume } = input;
  return {
    reactorArchitecture: preset.id,
    reactorLabel: preset.label,
    solverStatus: status,
    eventTrigger: inferEventTrigger(userControls, topology, status),
    telemetry: {
      timeS: round(telemetry.timeS, 2),
      thermalPowerMW: round(telemetry.thermalPowerW / 1e6, 1),
      electricPowerMW: round(telemetry.electricPowerW / 1e6, 1),
      fuelTempC: round(telemetry.fuelTempC, 1),
      coolantTempC: round(telemetry.coolantTempC, 1),
      voidFraction: round(telemetry.voidFraction, 3),
      voidCoefficientAlphaV: preset.voidCoefficientPerFullVoid,
      totalReactivityDeltaK: round(telemetry.reactivity, 5),
      closedCoolantLoop: topology.closedCoolantLoop,
      rodControlConnected: topology.rodControlConnected,
      gridConnected: topology.gridConnected,
    },
    neuralSurrogate: {
      predictedFuelTemp10sC: prediction ? round(prediction.predictedFuelTemp10sC, 1) : null,
      timeToThresholdSec: prediction ? round(prediction.timeToThresholdSec, 1) : null,
      recommendedRodInsertion: prediction ? round(prediction.recommendedRodInsertion, 3) : null,
      confidenceScore: prediction ? round(prediction.confidence, 2) : null,
      oodScore: prediction ? round(prediction.oodScore, 2) : null,
      outOfDistribution: prediction ? prediction.outOfDistribution : false,
    },
    weather: {
      releaseRateBq: scenario.releaseRateBq,
      releaseHeightM: scenario.releaseHeightM,
      windSpeedMs: scenario.windSpeedMs,
      windDirectionDeg: scenario.windDirectionDeg,
      pasquillStabilityClass: scenario.stabilityClass,
      peakDoseRateMsVPerHour: round(peakPlume.doseRateMsVPerHour, 3),
      peakZone: peakPlume.zone,
      peakDownwindKm: round(peakPlume.downwindDistanceM / 1000, 2),
    },
  };
}

export function buildAnalystSystemPrompt(): string {
  return [
    'You are the ReactorBench Safety Analyst.',
    'You are speaking to a reactor operator reading a control-room screen, in English.',
    'Rules:',
    '1. Cite ONLY numbers and states present in the telemetry JSON; never invent physics values.',
    '2. The deterministic RK4 solver status (solverStatus) is authoritative; never override it.',
    '3. The dose model is external gamma cloud-shine only (no inhalation or deposition); constants are teaching-calibrated.',
    '4. If the state is nominal, say so plainly and do not invent an emergency.',
    '5. Each field at most 3 sentences.',
    '6. Respond strictly as valid JSON with this exact schema:',
    '{"incidentDiagnosis":"string","designComparisonNote":"string","iaeaEmergencyBrief":{"priorityAction":"string","shelteringAndKI":"string"}}',
  ].join('\n');
}

export function buildAnalystUserPrompt(payload: SafetyGroundingPayload, question?: string): string {
  const trimmed = question?.trim();
  const base = `Telemetry JSON:\n${JSON.stringify(payload, null, 2)}`;
  if (!trimmed) {
    return `${base}\n\nProvide a grounded safety brief as valid JSON.`;
  }
  return `${base}\n\nOperator question: ${trimmed}\n\nAnswer within the JSON schema using only that telemetry.`;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Parse and validate structured JSON output from an LLM provider. */
export function parseAnalystResponse(
  rawText: string,
): Omit<SafetyBrief, 'source' | 'modelLabel' | 'fallbackReason'> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
    const iaea = parsed.iaeaEmergencyBrief as Record<string, unknown> | undefined;
    if (
      !isNonEmptyString(parsed.incidentDiagnosis) ||
      !isNonEmptyString(parsed.designComparisonNote) ||
      !iaea ||
      !isNonEmptyString(iaea.priorityAction) ||
      !isNonEmptyString(iaea.shelteringAndKI)
    ) {
      return null;
    }
    return {
      incidentDiagnosis: parsed.incidentDiagnosis.trim(),
      designComparisonNote: parsed.designComparisonNote.trim(),
      iaeaEmergencyBrief: {
        priorityAction: iaea.priorityAction.trim(),
        shelteringAndKI: iaea.shelteringAndKI.trim(),
      },
    };
  } catch {
    return null;
  }
}

function describeIaeaBrief(payload: SafetyGroundingPayload): SafetyBrief['iaeaEmergencyBrief'] {
  const { peakZone, peakDoseRateMsVPerHour, peakDownwindKm, pasquillStabilityClass, windDirectionDeg } =
    payload.weather;
  const windDesc = `Class ${pasquillStabilityClass}, wind from ${windDirectionDeg} deg`;
  const peakDesc = `${peakDoseRateMsVPerHour} mSv/h at ${peakDownwindKm} km downwind (${windDesc}, external cloud-shine model only)`;

  switch (peakZone) {
    case 'red':
      return {
        priorityAction: `RED zone (>= 10 mSv/h): immediate evacuation around peak ${peakDesc}.`,
        shelteringAndKI:
          'Issue potassium iodide (KI) and enforce sheltering beyond the evacuation boundary.',
      };
    case 'orange':
      return {
        priorityAction: `ORANGE zone (1.0-10 mSv/h): shelter in place for peak ${peakDesc}.`,
        shelteringAndKI:
          'Distribute potassium iodide (KI) and monitor plume path as weather shifts.',
      };
    case 'yellow':
      return {
        priorityAction: `YELLOW zone (0.1-1.0 mSv/h): environmental monitoring at peak ${peakDesc}.`,
        shelteringAndKI:
          'Prepare food/milk precautions along the downwind sector; evacuation not triggered by cloud-shine threshold.',
      };
    case 'outside':
      return {
        priorityAction: `OUTSIDE all IAEA action zones (< 0.1 mSv/h): peak ${peakDesc}.`,
        shelteringAndKI:
          'No protective action threshold reached on the schematic 200 m cloud-shine survey grid.',
      };
  }
}

/**
 * Deterministic rule-based safety brief used offline or whenever an API call
 * fails, hits rate limits, or has invalid credentials.
 */
export function generateDeterministicBrief(
  payload: SafetyGroundingPayload,
  fallbackReason?: string,
): SafetyBrief {
  const { telemetry: t, solverStatus, eventTrigger, reactorArchitecture, neuralSurrogate } = payload;
  const voidPct = (t.voidFraction * 100).toFixed(0);
  const oodNote = neuralSurrogate.outOfDistribution
    ? ` Neural surrogate is out-of-distribution (OOD ${neuralSurrogate.oodScore ?? 'N/A'}), so rely on the solver status.`
    : neuralSurrogate.predictedFuelTemp10sC !== null
      ? ` Surrogate projects ${neuralSurrogate.predictedFuelTemp10sC} °C fuel temp in +10 s (${Math.round((neuralSurrogate.confidenceScore ?? 0) * 100)}% conf).`
      : '';

  const incidentDiagnosis = [
    `Solver status is ${solverStatus.toUpperCase()} (${eventTrigger}) on ${reactorArchitecture}.`,
    `Core at ${t.thermalPowerMW} MWth (${t.electricPowerMW} MWe), fuel ${t.fuelTempC} °C, coolant ${t.coolantTempC} °C (${voidPct}% void), reactivity ${t.totalReactivityDeltaK}.`,
    !t.closedCoolantLoop
      ? 'Coolant loop is OPEN, mapping to zero pump heat removal.'
      : !t.rodControlConnected
        ? 'Control rod drive is disconnected from the core.'
        : '',
    oodNote,
  ]
    .filter(Boolean)
    .join(' ');

  const designComparisonNote =
    t.voidCoefficientAlphaV < 0
      ? `Modern PWR/SMR carries a negative void coefficient (alpha_v = ${t.voidCoefficientAlphaV}), so coolant boiling reduces reactivity passively, unlike Legacy RBMK (+0.03).`
      : `Legacy RBMK carries a positive void coefficient (alpha_v = +${t.voidCoefficientAlphaV}), so coolant boiling adds positive reactivity during loss-of-flow, unlike Modern PWR (-0.02).`;

  return {
    incidentDiagnosis,
    designComparisonNote,
    iaeaEmergencyBrief: describeIaeaBrief(payload),
    source: 'offline-fallback',
    modelLabel: 'Offline Deterministic',
    fallbackReason,
  };
}

/**
 * Pre-calibrated Zero-Key Demo responses for the three guided missions when no
 * custom operator question is supplied.
 */
export function lookupCachedBrief(
  payload: SafetyGroundingPayload,
  activeMissionId: string | null,
  question?: string,
): SafetyBrief | null {
  if (!activeMissionId || (question && question.trim().length > 0)) return null;

  const t = payload.telemetry;

  if (
    activeMissionId === 'mission-closed-loop' &&
    payload.reactorArchitecture === 'MODERN_PWR' &&
    payload.solverStatus === 'nominal' &&
    payload.eventTrigger === 'STEADY_STATE_OPERATION' &&
    t.closedCoolantLoop
  ) {
    return {
      incidentDiagnosis: `Steady-state nominal operation verified on MODERN_PWR: closed coolant loop active, ${t.thermalPowerMW} MWth (${t.electricPowerMW} MWe), fuel ${t.fuelTempC} °C, coolant ${t.coolantTempC} °C with 0% void.`,
      designComparisonNote:
        'At nominal pressure, MODERN_PWR keeps coolant subcooled (325 °C < 335 °C boiling) with negative Doppler and void coefficients (-0.02) stabilizing minor transients.',
      iaeaEmergencyBrief: describeIaeaBrief(payload),
      source: 'demo-cache',
      modelLabel: 'Zero-Key Demo Cache',
    };
  }

  if (
    activeMissionId === 'mission-inherent-safety' ||
    payload.eventTrigger === 'PUMP_FAILURE' ||
    payload.eventTrigger === 'SCRAM_ENGAGED'
  ) {
    const isRbmk = payload.reactorArchitecture === 'LEGACY_RBMK';
    const incidentDiagnosis = isRbmk
      ? payload.eventTrigger === 'SCRAM_ENGAGED'
        ? `SCRAM engaged on LEGACY_RBMK: negative SCRAM reactivity (${t.totalReactivityDeltaK}) drives thermal power down to ${t.thermalPowerMW} MWth while fuel stands at ${t.fuelTempC} °C.`
        : `Positive void excursion on LEGACY_RBMK: coolant boiling (${(t.voidFraction * 100).toFixed(0)}% void) combined with alpha_v = +${t.voidCoefficientAlphaV} drives reactivity (${t.totalReactivityDeltaK}) and power (${t.thermalPowerMW} MWth).`
      : `Passive shutdown response on MODERN_PWR: loss of flow heats coolant to ${t.coolantTempC} °C (${(t.voidFraction * 100).toFixed(0)}% void), and alpha_v = ${t.voidCoefficientAlphaV} inserts negative reactivity (${t.totalReactivityDeltaK}), dropping power to ${t.thermalPowerMW} MWth.`;

    return {
      incidentDiagnosis,
      designComparisonNote:
        'Direct physics contrast: under identical pump failure, MODERN_PWR (alpha_v = -0.02) self-moderates downward, whereas LEGACY_RBMK (alpha_v = +0.03) accelerates until SCRAM is triggered.',
      iaeaEmergencyBrief: describeIaeaBrief(payload),
      source: 'demo-cache',
      modelLabel: 'Zero-Key Demo Cache',
    };
  }

  if (activeMissionId === 'mission-iaea-zoning') {
    return {
      incidentDiagnosis: `Plume dispersion survey active (Stability Class ${payload.weather.pasquillStabilityClass}, wind from ${payload.weather.windDirectionDeg} deg at ${payload.weather.windSpeedMs} m/s); reactor solver remains ${payload.solverStatus.toUpperCase()} at ${t.thermalPowerMW} MWth.`,
      designComparisonNote:
        'Stability Class F (stable night inversion) suppresses vertical dispersion (sigma_z), keeping ground-level plume concentrations narrower and extending hazard zones farther downwind than daytime Class A-D.',
      iaeaEmergencyBrief: describeIaeaBrief(payload),
      source: 'demo-cache',
      modelLabel: 'Zero-Key Demo Cache',
    };
  }

  return null;
}
