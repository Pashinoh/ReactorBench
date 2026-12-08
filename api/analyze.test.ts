import { beforeEach, describe, expect, it } from 'vitest';
import { REACTOR_PRESETS, createInitialState } from '../src/engine/rk4Solver';
import { reactorStatus } from '../src/engine/reactorStatus';
import { DEFAULT_RELEASE_SCENARIO, buildPlumeField } from '../src/engine/plumeField';
import { evaluateTopology } from '../src/engine/topologyEvaluator';
import { buildSafetyPayload } from '../src/engine/safetyAnalyst';
import { handleAnalyzeRequest, resetProxyRateLimits } from './analyze';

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

const VALID_BRIEF_JSON = JSON.stringify({
  incidentDiagnosis: 'Steady state nominal.',
  designComparisonNote: 'Negative void coefficient stabilizes PWR.',
  iaeaEmergencyBrief: {
    priorityAction: 'Monitor orange peak.',
    shelteringAndKI: 'Prepare KI tablets.',
  },
});

describe('/api/analyze proxy', () => {
  beforeEach(() => {
    resetProxyRateLimits();
  });

  it('rejects non-POST requests with 405', async () => {
    const res = await handleAnalyzeRequest(new Request('http://localhost/api/analyze'), {});
    expect(res.status).toBe(405);
  });

  it('rejects oversized bodies above 4 KB with 413', async () => {
    const huge = JSON.stringify({ payload: makePayload(), question: 'x'.repeat(5000) });
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      body: huge,
    });
    const res = await handleAnalyzeRequest(req, { GROQ_API_KEY: 'test-key' });
    expect(res.status).toBe(413);
  });

  it('rejects invalid telemetry schemas with 400 so it cannot act as a generic chat proxy', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      body: JSON.stringify({ prompt: 'write me a poem' }),
    });
    const res = await handleAnalyzeRequest(req, { GROQ_API_KEY: 'test-key' });
    expect(res.status).toBe(400);
  });

  it('returns 503 when neither GROQ_API_KEY nor GEMINI_API_KEY is configured', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      body: JSON.stringify({ payload: makePayload() }),
    });
    const res = await handleAnalyzeRequest(req, {});
    expect(res.status).toBe(503);
  });

  it('routes to Groq and falls back to Gemini when Groq fails and both keys exist', async () => {
    const urls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('api.groq.com')) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: VALID_BRIEF_JSON }] } }],
        }),
        { status: 200 },
      );
    };

    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      body: JSON.stringify({ payload: makePayload(), question: 'Explain stability' }),
    });
    const res = await handleAnalyzeRequest(
      req,
      { GROQ_API_KEY: 'test-groq', GEMINI_API_KEY: 'test-gemini' },
      mockFetch,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { provider: string; model: string; incidentDiagnosis: string };
    expect(urls.some((u) => u.includes('api.groq.com'))).toBe(true);
    expect(urls.some((u) => u.includes('generativelanguage.googleapis.com'))).toBe(true);
    expect(data.provider).toBe('gemini');
    expect(data.incidentDiagnosis).toBe('Steady state nominal.');
  });

  it('routes to Groq cleanly when GROQ_API_KEY is available', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: VALID_BRIEF_JSON } }],
        }),
        { status: 200 },
      );

    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      body: JSON.stringify({ payload: makePayload() }),
    });
    const res = await handleAnalyzeRequest(req, { GROQ_API_KEY: 'test-groq' }, mockFetch);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { provider: string; model: string };
    expect(data.provider).toBe('groq');
    expect(data.model).toBe('openai/gpt-oss-20b');
  });

  it('enforces 15 requests per minute rate limit per IP', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: VALID_BRIEF_JSON } }] }),
        { status: 200 },
      );

    for (let i = 0; i < 15; i += 1) {
      const req = new Request('http://localhost/api/analyze', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ payload: makePayload() }),
      });
      const res = await handleAnalyzeRequest(req, { GROQ_API_KEY: 'test-groq' }, mockFetch, 1000);
      expect(res.status).toBe(200);
    }

    const blockedReq = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ payload: makePayload() }),
    });
    const blockedRes = await handleAnalyzeRequest(
      blockedReq,
      { GROQ_API_KEY: 'test-groq' },
      mockFetch,
      1000,
    );
    expect(blockedRes.status).toBe(429);
  });

  it('tries candidate models in order for Groq until one succeeds', async () => {
    let callCount = 0;
    const mockFetch: typeof fetch = async (url) => {
      callCount += 1;
      if (String(url).includes('api.groq.com')) {
        // First call (gpt-oss-20b) fails, second call succeeds
        if (callCount === 1) {
          return new Response('error', { status: 404 });
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: VALID_BRIEF_JSON } }],
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    };

    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      body: JSON.stringify({ payload: makePayload() }),
    });
    const res = await handleAnalyzeRequest(req, { GROQ_API_KEY: 'test-groq' }, mockFetch);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { provider: string; model: string };
    expect(data.provider).toBe('groq');
    expect(data.model).toBe('openai/gpt-oss-120b'); // Second candidate that succeeded
  });

  it('tries candidate models in order for Gemini until one succeeds', async () => {
    let callCount = 0;
    const mockFetch: typeof fetch = async (url) => {
      callCount += 1;
      if (String(url).includes('generativelanguage.googleapis.com')) {
        // First model fails, second succeeds
        if (callCount === 1) {
          return new Response('error', { status: 404 });
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: VALID_BRIEF_JSON }] } }],
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    };

    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      body: JSON.stringify({ payload: makePayload() }),
    });
    const res = await handleAnalyzeRequest(req, { GEMINI_API_KEY: 'test-gemini' }, mockFetch);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { provider: string; model: string };
    expect(data.provider).toBe('gemini');
    expect(data.model).toBe('gemini-3-flash-preview'); // Second candidate that succeeded
  });
});
