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
  listGeminiModels as fetchListGeminiModels,
  listGroqModels as fetchListGroqModels,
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
    expect(brief.modelLabel).toBe('gemini-3.6-flash');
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

  it('provides actionable 404 reason with model name', async () => {
    const payload = makePayload();
    const mockFetch: typeof fetch = async () => new Response('not found', { status: 404 });
    const brief = await analyzeTelemetry({
      payload,
      activeMissionId: null,
      config: { ...DEFAULT_AI_CONFIG, mode: 'gemini-byok', geminiKey: 'test-gemini-key', geminiModel: 'gemini-3.6-flash' },
      fetchImpl: mockFetch,
    });
    expect(brief.source).toBe('offline-fallback');
    expect(brief.fallbackReason).toContain('gemini-3.6-flash');
    expect(brief.fallbackReason).toContain('not found');
    expect(brief.fallbackReason).toContain('Open API KEY');
  });

  it('tries the next Gemini model after a 404 and reports the model that worked', async () => {
    const payload = makePayload();
    const tried: string[] = [];
    const mockFetch: typeof fetch = async (url) => {
      const model = decodeURIComponent(String(url).split('/models/')[1]?.split(':')[0] ?? '');
      tried.push(model);
      if (tried.length === 1) return new Response('not found', { status: 404 });
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: VALID_JSON_BRIEF }] } }],
        }),
        { status: 200 },
      );
    };

    const brief = await analyzeTelemetry({
      payload,
      activeMissionId: null,
      config: {
        ...DEFAULT_AI_CONFIG,
        mode: 'gemini-byok',
        geminiKey: 'test-gemini-key',
        geminiModel: 'gemini-retired-id',
      },
      fetchImpl: mockFetch,
    });

    expect(tried).toEqual(['gemini-retired-id', 'gemini-3.6-flash']);
    expect(brief.source).toBe('gemini-byok');
    expect(brief.modelLabel).toBe('gemini-3.6-flash');
  });

  it('stops at the first non-404 error instead of burning every model id', async () => {
    const payload = makePayload();
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls += 1;
      return new Response('unauthorized', { status: 401 });
    };

    const brief = await analyzeTelemetry({
      payload,
      activeMissionId: null,
      config: { ...DEFAULT_AI_CONFIG, mode: 'gemini-byok', geminiKey: 'bad-key' },
      fetchImpl: mockFetch,
    });

    expect(calls).toBe(1);
    expect(brief.source).toBe('offline-fallback');
    expect(brief.fallbackReason).toContain('401');
  });
});

describe('live model discovery', () => {
  it('returns Gemini model IDs from the live API', async () => {
    const mockFetch: typeof fetch = async (url) => {
      if (String(url).includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-3.6-flash',
                displayName: 'Gemini 3.6 Flash',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-3-flash-preview',
                displayName: 'Gemini 3 Flash Preview',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    };
    const models = await fetchListGeminiModels('test-key', mockFetch);
    expect(models).toContain('gemini-3.6-flash');
    expect(models).toContain('gemini-3-flash-preview');
  });

  it('returns empty array on Gemini API error', async () => {
    const mockFetch: typeof fetch = async () => new Response('error', { status: 401 });
    const models = await fetchListGeminiModels('test-key', mockFetch);
    expect(models).toEqual([]);
  });

  it('returns empty array on network error for Gemini', async () => {
    const mockFetch: typeof fetch = async () => { throw new Error('network down'); };
    const models = await fetchListGeminiModels('test-key', mockFetch);
    expect(models).toEqual([]);
  });

  it('returns Groq model IDs from the live API', async () => {
    const mockFetch: typeof fetch = async (url) => {
      if (String(url).includes('api.groq.com')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'openai/gpt-oss-20b', object: 'model' },
              { id: 'llama-3.3-70b-versatile', object: 'model' },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    };
    const models = await fetchListGroqModels('test-key', mockFetch);
    expect(models).toContain('openai/gpt-oss-20b');
    expect(models).toContain('llama-3.3-70b-versatile');
  });

  it('returns empty array on Groq API error', async () => {
    const mockFetch: typeof fetch = async () => new Response('error', { status: 401 });
    const models = await fetchListGroqModels('test-key', mockFetch);
    expect(models).toEqual([]);
  });

  it('filters Gemini models by generateContent support', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          models: [
            {
              name: 'models/gemini-3.6-flash',
              supportedGenerationMethods: ['generateContent'],
            },
            {
              name: 'models/gemini-tts',
              supportedGenerationMethods: ['generateContent', 'streamGenerateContent'],
            },
          ],
        }),
        { status: 200 },
      );
    const models = await fetchListGeminiModels('test-key', mockFetch);
    expect(models).toContain('gemini-3.6-flash');
  });
});
