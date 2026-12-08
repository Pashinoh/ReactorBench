import { describe, expect, it } from 'vitest';
import { REACTOR_PRESETS, createInitialState } from './rk4Solver';
import { reactorStatus } from './reactorStatus';
import { DEFAULT_RELEASE_SCENARIO, buildPlumeField } from './plumeField';
import { evaluateTopology } from './topologyEvaluator';
import {
  buildAnalystSystemPrompt,
  buildAnalystUserPrompt,
  buildSafetyPayload,
  generateDeterministicBrief,
  lookupCachedBrief,
  parseAnalystResponse,
} from './safetyAnalyst';

function nominalPayload() {
  const preset = REACTOR_PRESETS.MODERN_PWR;
  const state = createInitialState(preset);
  const topology = evaluateTopology([], []);
  const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO);
  return buildSafetyPayload({
    preset,
    status: reactorStatus(preset, state),
    telemetry: state,
    prediction: null,
    userControls: {
      rodInsertion: 0,
      pumpFlowMultiplier: 1,
      scram: false,
      pumpFailed: false,
      heatSinkDisconnected: false,
    },
    topology: { ...topology, closedCoolantLoop: true, rodControlConnected: true, gridConnected: true },
    scenario: DEFAULT_RELEASE_SCENARIO,
    peakPlume: field.peak,
  });
}

describe('safetyAnalyst payload & prompts', () => {
  it('grounds telemetry and weather fields from the solver and plume peak', () => {
    const payload = nominalPayload();
    expect(payload.reactorArchitecture).toBe('MODERN_PWR');
    expect(payload.solverStatus).toBe('nominal');
    expect(payload.telemetry.thermalPowerMW).toBe(3000);
    expect(payload.telemetry.fuelTempC).toBe(650);
    expect(payload.weather.peakZone).toBe('orange');

    const system = buildAnalystSystemPrompt();
    expect(system).toContain('solverStatus');
    expect(system).toContain('cloud-shine');

    const user = buildAnalystUserPrompt(payload, 'Why is it stable?');
    expect(user).toContain('Why is it stable?');
    expect(user).toContain('MODERN_PWR');
  });

  it('states solver-authoritative rule in system prompt', () => {
    const system = buildAnalystSystemPrompt();
    expect(system).toContain('authoritative');
    expect(system).toContain('never override');
  });

  it('states cloud-shine limitation in system prompt', () => {
    const system = buildAnalystSystemPrompt();
    expect(system).toContain('cloud-shine');
    expect(system).toContain('no inhalation');
    expect(system).toContain('deposition');
  });

  it('includes length limit in system prompt', () => {
    const system = buildAnalystSystemPrompt();
    expect(system).toContain('3 sentences');
  });

  it('includes operator audience in system prompt', () => {
    const system = buildAnalystSystemPrompt();
    expect(system).toContain('operator');
    expect(system).toContain('control-room');
  });

  it('includes telemetry JSON in user prompt', () => {
    const payload = nominalPayload();
    const user = buildAnalystUserPrompt(payload);
    expect(user).toContain('Telemetry JSON');
    expect(user).toContain('MODERN_PWR');
  });

  it('includes operator question in user prompt when provided', () => {
    const payload = nominalPayload();
    const user = buildAnalystUserPrompt(payload, 'What is the power?');
    expect(user).toContain('Operator question');
    expect(user).toContain('What is the power?');
  });

  it('instructs using only the telemetry JSON in user prompt when question provided', () => {
    const payload = nominalPayload();
    const user = buildAnalystUserPrompt(payload, 'What is the power?');
    expect(user).toContain('using only that telemetry');
  });
});

describe('parseAnalystResponse', () => {
  it('parses fenced or plain JSON matching the schema', () => {
    const raw = [
      '```json',
      JSON.stringify({
        incidentDiagnosis: 'Nominal steady state.',
        designComparisonNote: 'PWR has negative void feedback.',
        iaeaEmergencyBrief: {
          priorityAction: 'Monitor plume.',
          shelteringAndKI: 'Shelter in orange zone.',
        },
      }),
      '```',
    ].join('\n');

    const parsed = parseAnalystResponse(raw);
    expect(parsed).toEqual({
      incidentDiagnosis: 'Nominal steady state.',
      designComparisonNote: 'PWR has negative void feedback.',
      iaeaEmergencyBrief: {
        priorityAction: 'Monitor plume.',
        shelteringAndKI: 'Shelter in orange zone.',
      },
    });
  });

  it('returns null on malformed or incomplete JSON', () => {
    expect(parseAnalystResponse('not json')).toBeNull();
    expect(parseAnalystResponse('{"incidentDiagnosis":""}')).toBeNull();
  });
});

describe('deterministic fallback & demo cache', () => {
  it('generates a complete offline brief across all IAEA zones', () => {
    const payload = nominalPayload();
    const brief = generateDeterministicBrief(payload, 'API unavailable');
    expect(brief.source).toBe('offline-fallback');
    expect(brief.fallbackReason).toBe('API unavailable');
    expect(brief.incidentDiagnosis).toContain('MODERN_PWR');
    expect(brief.designComparisonNote).toContain('negative void coefficient');
    expect(brief.iaeaEmergencyBrief.priorityAction).toContain('ORANGE');
  });

  it('returns calibrated demo cache only when no custom question is supplied', () => {
    const payload = nominalPayload();
    const cached = lookupCachedBrief(payload, 'mission-closed-loop');
    expect(cached?.source).toBe('demo-cache');
    expect(lookupCachedBrief(payload, 'mission-closed-loop', 'What if rods drop?')).toBeNull();
  });
});
