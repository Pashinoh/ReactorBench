/**
 * In-browser deterministic verification suite.
 *
 * Runs the real RK4 solver, neural surrogate, and grounding fallback logic
 * directly inside the browser so users and judges can audit the physics and
 * AI claims on live code rather than static badges.
 */

import { predictSurrogate } from './neuralPredictor';
import { DEFAULT_RELEASE_SCENARIO, buildPlumeField } from './plumeField';
import { reactorStatus } from './reactorStatus';
import { REACTOR_PRESETS, createInitialState, simulate } from './rk4Solver';
import {
  buildSafetyPayload,
  generateDeterministicBrief,
  parseAnalystResponse,
} from './safetyAnalyst';
import { evaluateTopology } from './topologyEvaluator';

export interface VerificationCheckResult {
  id: string;
  title: string;
  passed: boolean;
  detail: string;
}

export interface VerificationReport {
  allPassed: boolean;
  checks: VerificationCheckResult[];
}

export function runInBrowserVerification(): VerificationReport {
  const checks: VerificationCheckResult[] = [];

  // 1. RK4 numerical stability under extreme fault (full rod insertion + 0% pump for 60 s)
  const pwr = REACTOR_PRESETS.MODERN_PWR;
  const stabilitySamples = simulate(
    pwr,
    { rodInsertion: 1, pumpFlowMultiplier: 0, scram: false },
    { durationS: 60, sampleHz: 2 },
  );
  const allFinite = stabilitySamples.every(
    (s) =>
      Number.isFinite(s.thermalPowerW) &&
      Number.isFinite(s.fuelTempC) &&
      Number.isFinite(s.coolantTempC) &&
      Number.isFinite(s.reactivity),
  );
  const finalSample = stabilitySamples[stabilitySamples.length - 1];
  checks.push({
    id: 'rk4-stability',
    title: 'RK4 60 s fault stability (0 NaN / Infinity)',
    passed: allFinite && stabilitySamples.length > 10,
    detail: allFinite
      ? `${stabilitySamples.length} samples finite; final power ${(finalSample.thermalPowerW / 1e6).toFixed(1)} MW`
      : 'Non-finite state encountered during 60 s integration.',
  });

  // 2. Inherent safety proof: pump failure at 15 s (MODERN_PWR drops < 500 MW, LEGACY_RBMK rises > 4500 MW)
  const pwrPumpSamples = simulate(
    pwr,
    { rodInsertion: 0, pumpFlowMultiplier: 0, scram: false },
    { durationS: 15, sampleHz: 4 },
  );
  const rbmk = REACTOR_PRESETS.LEGACY_RBMK;
  const rbmkPumpSamples = simulate(
    rbmk,
    { rodInsertion: 0, pumpFlowMultiplier: 0, scram: false },
    { durationS: 15, sampleHz: 4 },
  );
  const pwrFinalMW = pwrPumpSamples[pwrPumpSamples.length - 1].thermalPowerW / 1e6;
  const rbmkPeakMW = Math.max(...rbmkPumpSamples.map((s) => s.thermalPowerW)) / 1e6;
  const safetyContrastPassed = pwrFinalMW < 500 && rbmkPeakMW > 4500;
  checks.push({
    id: 'inherent-safety',
    title: 'Pump failure contrast: PWR < 500 MW vs RBMK > 4500 MW',
    passed: safetyContrastPassed,
    detail: `PWR at 15 s: ${pwrFinalMW.toFixed(1)} MW | RBMK peak: ${rbmkPeakMW.toFixed(1)} MW`,
  });

  // 3. Surrogate nominal confidence & OOD guard
  const nominalState = createInitialState(pwr);
  const nominalPred = predictSurrogate(pwr, nominalState, {
    rodInsertion: 0,
    pumpFlowMultiplier: 1,
    scram: false,
  });
  const oodState = {
    ...nominalState,
    fuelTempC: pwr.coreDamageTempC * 0.95,
    thermalPowerW: pwr.thermalPowerNominalW * 2.5,
  };
  const oodPred = predictSurrogate(pwr, oodState, {
    rodInsertion: 0,
    pumpFlowMultiplier: 0,
    scram: true,
  });
  const surrogatePassed =
    !nominalPred.outOfDistribution &&
    nominalPred.confidence >= 0.6 &&
    oodPred.outOfDistribution &&
    oodPred.confidence < 0.6 &&
    oodPred.label === 'LOW CONFIDENCE (OOD)';
  checks.push({
    id: 'surrogate-ood',
    title: 'Neural surrogate nominal confidence & OOD guard',
    passed: surrogatePassed,
    detail: `Nominal conf ${(nominalPred.confidence * 100).toFixed(0)}% | Extreme OOD ${oodPred.oodScore.toFixed(2)} (${oodPred.label ?? 'none'})`,
  });

  // 4. Grounded deterministic brief & strict JSON schema check
  const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO);
  const payload = buildSafetyPayload({
    preset: pwr,
    status: reactorStatus(pwr, nominalState),
    telemetry: nominalState,
    prediction: nominalPred,
    userControls: {
      rodInsertion: 0,
      pumpFlowMultiplier: 1,
      scram: false,
      pumpFailed: false,
      heatSinkDisconnected: false,
    },
    topology: evaluateTopology([], []),
    scenario: DEFAULT_RELEASE_SCENARIO,
    peakPlume: field.peak,
  });
  const offlineBrief = generateDeterministicBrief(payload, 'Verification drill');
  const roundTrip = parseAnalystResponse(
    JSON.stringify({
      incidentDiagnosis: offlineBrief.incidentDiagnosis,
      designComparisonNote: offlineBrief.designComparisonNote,
      iaeaEmergencyBrief: offlineBrief.iaeaEmergencyBrief,
    }),
  );
  const adapterPassed =
    offlineBrief.source === 'offline-fallback' &&
    roundTrip !== null &&
    roundTrip.incidentDiagnosis.includes('MODERN_PWR');
  checks.push({
    id: 'grounding-fallback',
    title: 'Telemetry grounding & deterministic fallback schema',
    passed: adapterPassed,
    detail: adapterPassed
      ? `Offline brief grounded (${payload.weather.peakZone.toUpperCase()} peak ${payload.weather.peakDoseRateMsVPerHour} mSv/h)`
      : 'Grounding brief validation failed.',
  });

  return {
    allPassed: checks.every((c) => c.passed),
    checks,
  };
}
