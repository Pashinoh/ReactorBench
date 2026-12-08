/**
 * Stateless Edge/Serverless proxy for Zero-Key Demo telemetry analysis.
 *
 * Supports both Groq and Google Gemini via server-side environment variables
 * (GROQ_API_KEY / GEMINI_API_KEY, never VITE_-prefixed), enforces a strict
 * payload schema and size limit so it cannot be abused as a generic chat proxy,
 * and applies an in-memory per-IP rate limit (15 requests/minute).
 */

import {
  buildAnalystSystemPrompt,
  buildAnalystUserPrompt,
  parseAnalystResponse,
  type SafetyGroundingPayload,
} from '../src/engine/safetyAnalyst';

export const config = {
  runtime: 'edge',
};

const MAX_BODY_BYTES = 4096;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 15;

const GROQ_MODEL_CANDIDATES = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
];

const GEMINI_MODEL_CANDIDATES = [
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
];

export interface ServerEnv {
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
}

export interface AnalyzeProxyBody {
  payload: SafetyGroundingPayload;
  question?: string;
  preferredProvider?: 'auto' | 'groq' | 'gemini';
}

const rateBuckets = new Map<string, number[]>();

export function resetProxyRateLimits(): void {
  rateBuckets.clear();
}

function isRateLimited(ip: string, nowMs: number): boolean {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (rateBuckets.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX) {
    rateBuckets.set(ip, recent);
    return true;
  }
  recent.push(nowMs);
  rateBuckets.set(ip, recent);
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isValidPayload(value: unknown): value is SafetyGroundingPayload {
  if (!isRecord(value)) return false;
  if (typeof value.reactorArchitecture !== 'string') return false;
  if (!['nominal', 'caution', 'critical'].includes(String(value.solverStatus))) return false;
  if (!isRecord(value.telemetry) || typeof value.telemetry.thermalPowerMW !== 'number') return false;
  if (!isRecord(value.weather) || typeof value.weather.windSpeedMs !== 'number') return false;
  return true;
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function callGroq(
  apiKey: string,
  payload: SafetyGroundingPayload,
  question: string | undefined,
  fetchImpl: typeof fetch,
): Promise<{ incidentDiagnosis: string; designComparisonNote: string; iaeaEmergencyBrief: { priorityAction: string; shelteringAndKI: string }; provider: 'groq'; model: string } | null> {
  for (const model of GROQ_MODEL_CANDIDATES) {
    try {
      const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: buildAnalystSystemPrompt() },
            { role: 'user', content: buildAnalystUserPrompt(payload, question) },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.2,
        }),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const parsed = parseAnalystResponse(data.choices?.[0]?.message?.content ?? '');
      if (parsed) {
        return { ...parsed, provider: 'groq', model };
      }
    } catch {
      // Try next model
    }
  }
  return null;
}

async function callGemini(
  apiKey: string,
  payload: SafetyGroundingPayload,
  question: string | undefined,
  fetchImpl: typeof fetch,
): Promise<{ incidentDiagnosis: string; designComparisonNote: string; iaeaEmergencyBrief: { priorityAction: string; shelteringAndKI: string }; provider: 'gemini'; model: string } | null> {
  for (const model of GEMINI_MODEL_CANDIDATES) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: buildAnalystSystemPrompt() }] },
          contents: [{ role: 'user', parts: [{ text: buildAnalystUserPrompt(payload, question) }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const rawText =
        data.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? '')
          .join('') ?? '';
      const parsed = parseAnalystResponse(rawText);
      if (parsed) {
        return { ...parsed, provider: 'gemini', model };
      }
    } catch {
      // Try next model
    }
  }
  return null;
}

export async function handleAnalyzeRequest(
  request: Request,
  env: ServerEnv,
  fetchImpl: typeof fetch = globalThis.fetch,
  nowMs: number = Date.now(),
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'local';
  if (isRateLimited(ip, nowMs)) {
    return jsonResponse({ error: 'Rate limit exceeded (max 15 requests/minute)' }, 429);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'Request body exceeds 4 KB limit' }, 413);
  }

  let parsedBody: Partial<AnalyzeProxyBody>;
  try {
    parsedBody = JSON.parse(rawBody) as Partial<AnalyzeProxyBody>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (!isValidPayload(parsedBody.payload)) {
    return jsonResponse({ error: 'Invalid telemetry payload schema' }, 400);
  }

  const question =
    typeof parsedBody.question === 'string' ? parsedBody.question.slice(0, 300) : undefined;
  const groqKey = env.GROQ_API_KEY?.trim() || '';
  const geminiKey = env.GEMINI_API_KEY?.trim() || '';

  if (!groqKey && !geminiKey) {
    return jsonResponse({ error: 'No server AI provider key configured' }, 503);
  }

  const order: ('groq' | 'gemini')[] =
    parsedBody.preferredProvider === 'gemini' ? ['gemini', 'groq'] : ['groq', 'gemini'];

  for (const provider of order) {
    try {
      if (provider === 'groq' && groqKey) {
        const result = await callGroq(groqKey, parsedBody.payload, question, fetchImpl);
        if (result) return jsonResponse(result, 200);
      }
      if (provider === 'gemini' && geminiKey) {
        const result = await callGemini(geminiKey, parsedBody.payload, question, fetchImpl);
        if (result) return jsonResponse(result, 200);
      }
    } catch {
      // Try next configured provider before failing over to offline brief.
    }
  }

  return jsonResponse({ error: 'Upstream AI providers unavailable' }, 502);
}

export default async function handler(request: Request): Promise<Response> {
  const env: ServerEnv = {
    GROQ_API_KEY: typeof process !== 'undefined' ? process.env.GROQ_API_KEY : undefined,
    GEMINI_API_KEY: typeof process !== 'undefined' ? process.env.GEMINI_API_KEY : undefined,
  };
  return handleAnalyzeRequest(request, env);
}
