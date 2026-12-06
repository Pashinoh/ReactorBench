import { describe, expect, it } from 'vitest';
import { REACTOR_PRESETS, createInitialState } from '../engine/rk4Solver';
import { reactorStatus } from '../engine/reactorStatus';
import { DEFAULT_RELEASE_SCENARIO, buildPlumeField } from '../engine/plumeField';
import { evaluateTopology } from '../engine/topologyEvaluator';
import { buildSafetyPayload } from '../engine/safetyAnalyst';
import {
  DEFAULT_AI_CONFIG,
  GROQ_MODELS,
  analyzeTelemetry,
  clearAiConfig,
  getAiConfig,
  saveAiConfig,
  type StorageLike,
} from './aiAdapter';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function makePayload() {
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

const VALID_JSON_BRIEF = JSON.stringify({
  incidentDiagnosis: 'Telemetry indicates stable operation.',
  designComparisonNote: 'Negative void coefficient stabilizes PWR.',
  iaeaEmergencyBrief: {
    priorityAction: 'Monitor orange peak.',
    shelteringAndKI: 'Prepare KI tablets.',
  },
});

describe('sessionStorage AI config', () => {
  it('saves, reads, and clears credentials strictly in session storage', () => {
    const storage = makeMemoryStorage();
    expect(getAiConfig(storage)).toEqual(DEFAULT_AI_CONFIG);

    saveAiConfig(
      {
        ...DEFAULT_AI_CONFIG,
        mode: 'groq-byok',
        groqKey: '  test-groq-key-value  ',
        groqModel: 'llama-3.1-8b-instant',
      },
      storage,
    );

    const loaded = getAiConfig(storage);
    expect(loaded.mode).toBe('groq-byok');
    expect(loaded.groqKey).toBe('test-groq-key-value');
    expect(loaded.groqModel).toBe('llama-3.1-8b-instant');

    expect(clearAiConfig(storage)).toEqual(DEFAULT_AI_CONFIG);
    expect(getAiConfig(storage)).toEqual(DEFAULT_AI_CONFIG);
    expect(GROQ_MODELS).toContain('qwen/qwen3.8-27b');
  });
});

describe('analyzeTelemetry resilience', () => {
  it('uses Zero-Key Demo cache for preset missions without network calls', async () => {
    const payload = makePayload();
    const brief = await analyzeTelemetry({
      payload,
      activeMissionId: 'mission-closed-loop',
      config: DEFAULT_AI_CONFIG,
    });
    expect(brief.source).toBe('demo-cache');
  });

  it('calls /api/analyze in Zero-Key Demo mode for free play or custom questions', async () => {
    const payload = makePayload();
    let calledUrl = '';
    const mockFetch: typeof fetch = async (input) => {
      calledUrl = String(input);
      return new Response(
        JSON.stringify({
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          ...JSON.parse(VALID_JSON_BRIEF),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const brief = await analyzeTelemetry({
      payload,
      activeMissionId: null,
      question: 'Why is power stable?',
      config: DEFAULT_AI_CONFIG,
      fetchImpl: mockFetch,
    });
    expect(calledUrl).toBe('/api/analyze');
    expect(brief.source).toBe('groq-proxy');
    expect(brief.modelLabel).toBe('openai/gpt-oss-20b');
  });

  it('calls Gemini REST endpoint and parses structured JSON on HTTP 200', async () => {
    const payload = makePayload();
    let calledUrl = '';
    const mockFetch: typeof fetch = async (input) => {
      calledUrl = String(input);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: VALID_JSON_BRIEF }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const brief = await analyzeTelemetry({
      payload,
      activeMissionId: null,
      config: { ...DEFAULT_AI_CONFIG, mode: 'gemini-byok', geminiKey: 'test-gemini-key' },
      fetchImpl: mockFetch,
    });

    expect(calledUrl).toContain('generativelanguage.googleapis.com');
    expect(brief.source).toBe('gemini-byok');
    expect(brief.modelLabel).toBe('gemini-2.5-flash');
    expect(brief.incidentDiagnosis).toBe('Telemetry indicates stable operation.');
  });

  it('calls Groq chat completions endpoint and parses structured JSON on HTTP 200', async () => {
    const payload = makePayload();
    let calledUrl = '';
    let authHeader = '';
    const mockFetch: typeof fetch = async (input, init) => {
      calledUrl = String(input);
      authHeader = (init?.headers as Record<string, string>).Authorization ?? '';
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: VALID_JSON_BRIEF } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const brief = await analyzeTelemetry({
      payload,
      activeMissionId: null,
      config: {
        ...DEFAULT_AI_CONFIG,
        mode: 'groq-byok',
        groqKey: 'test-groq-key',
        groqModel: 'llama-3.3-70b-versatile',
      },
      fetchImpl: mockFetch,
    });

    expect(calledUrl).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(authHeader).toBe('Bearer test-groq-key');
    expect(brief.source).toBe('groq-byok');
    expect(brief.modelLabel).toBe('llama-3.3-70b-versatile');
  });

  it('falls back deterministically on HTTP 400, 401, 429, or network errors', async () => {
    const payload = makePayload();
    for (const status of [400, 401, 429]) {
      const mockFetch: typeof fetch = async () => new Response('error', { status });
      const brief = await analyzeTelemetry({
        payload,
        activeMissionId: null,
        config: { ...DEFAULT_AI_CONFIG, mode: 'groq-byok', groqKey: 'test-groq-key' },
        fetchImpl: mockFetch,
      });
      expect(brief.source).toBe('offline-fallback');
      expect(brief.fallbackReason).toContain(String(status));
    }

    const failingFetch: typeof fetch = async () => {
      throw new Error('offline');
    };
    const offlineBrief = await analyzeTelemetry({
      payload,
      activeMissionId: null,
      config: { ...DEFAULT_AI_CONFIG, mode: 'gemini-byok', geminiKey: 'test-gemini-key' },
      fetchImpl: failingFetch,
    });
    expect(offlineBrief.source).toBe('offline-fallback');
  });
});
