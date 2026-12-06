/**
 * Browser fetch adapter and sessionStorage credential store for Layer 2 AI.
 *
 * Supports Zero-Key Demo (calibrated cache + offline deterministic brief),
 * Google Gemini BYOK, and Groq API BYOK via native fetch with zero SDK bloat.
 * API keys are kept strictly in sessionStorage and never persisted to disk.
 */

import {
  buildAnalystSystemPrompt,
  buildAnalystUserPrompt,
  generateDeterministicBrief,
  lookupCachedBrief,
  parseAnalystResponse,
  type SafetyBrief,
  type SafetyGroundingPayload,
} from '../engine/safetyAnalyst';

export type AiProviderMode = 'zero-key-demo' | 'gemini-byok' | 'groq-byok';

export const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro'] as const;
export const GROQ_MODELS = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
] as const;

export type GeminiModel = (typeof GEMINI_MODELS)[number];
export type GroqModel = (typeof GROQ_MODELS)[number];

export interface AiConfig {
  mode: AiProviderMode;
  geminiKey: string;
  geminiModel: GeminiModel;
  groqKey: string;
  groqModel: GroqModel;
}

export const SESSION_STORAGE_KEY = 'reactorbench.ai.config';

export const DEFAULT_AI_CONFIG: AiConfig = {
  mode: 'zero-key-demo',
  geminiKey: '',
  geminiModel: 'gemini-2.5-flash',
  groqKey: '',
  groqModel: 'openai/gpt-oss-20b',
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultSessionStorage(): StorageLike | null {
  try {
    return typeof globalThis.sessionStorage !== 'undefined' ? globalThis.sessionStorage : null;
  } catch {
    return null;
  }
}

export function getAiConfig(storage: StorageLike | null = defaultSessionStorage()): AiConfig {
  if (!storage) return { ...DEFAULT_AI_CONFIG };
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    const mode: AiProviderMode =
      parsed.mode === 'gemini-byok' || parsed.mode === 'groq-byok' ? parsed.mode : 'zero-key-demo';
    const geminiModel: GeminiModel = GEMINI_MODELS.includes(parsed.geminiModel as GeminiModel)
      ? (parsed.geminiModel as GeminiModel)
      : DEFAULT_AI_CONFIG.geminiModel;
    const groqModel: GroqModel = GROQ_MODELS.includes(parsed.groqModel as GroqModel)
      ? (parsed.groqModel as GroqModel)
      : DEFAULT_AI_CONFIG.groqModel;

    return {
      mode,
      geminiKey: typeof parsed.geminiKey === 'string' ? parsed.geminiKey : '',
      geminiModel,
      groqKey: typeof parsed.groqKey === 'string' ? parsed.groqKey : '',
      groqModel,
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(
  config: AiConfig,
  storage: StorageLike | null = defaultSessionStorage(),
): AiConfig {
  const sanitized: AiConfig = {
    mode: config.mode,
    geminiKey: config.geminiKey.trim(),
    geminiModel: GEMINI_MODELS.includes(config.geminiModel)
      ? config.geminiModel
      : DEFAULT_AI_CONFIG.geminiModel,
    groqKey: config.groqKey.trim(),
    groqModel: GROQ_MODELS.includes(config.groqModel)
      ? config.groqModel
      : DEFAULT_AI_CONFIG.groqModel,
  };
  if (storage) {
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sanitized));
  }
  return sanitized;
}

export function clearAiConfig(storage: StorageLike | null = defaultSessionStorage()): AiConfig {
  if (storage) {
    storage.removeItem(SESSION_STORAGE_KEY);
  }
  return { ...DEFAULT_AI_CONFIG };
}

export interface AnalyzeOptions {
  payload: SafetyGroundingPayload;
  activeMissionId: string | null;
  question?: string;
  config?: AiConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function httpFallbackReason(provider: 'Gemini' | 'Groq', status: number): string {
  if (status === 400 || status === 401 || status === 403) {
    return `${provider} API key rejected (HTTP ${status}); showing offline brief.`;
  }
  if (status === 429) {
    return `${provider} rate limit reached (HTTP 429); showing offline brief.`;
  }
  return `${provider} request failed (HTTP ${status}); showing offline brief.`;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callProviderJson(options: {
  provider: 'Gemini' | 'Groq';
  source: 'gemini-byok' | 'groq-byok';
  modelLabel: string;
  url: string;
  init: RequestInit;
  extractText: (data: unknown) => string;
  payload: SafetyGroundingPayload;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<SafetyBrief> {
  const { provider, source, modelLabel, url, init, extractText, payload, fetchImpl, timeoutMs } = options;
  try {
    const response = await fetchWithTimeout(fetchImpl, url, init, timeoutMs);
    if (!response.ok) {
      return generateDeterministicBrief(payload, httpFallbackReason(provider, response.status));
    }
    const data: unknown = await response.json();
    const parsed = parseAnalystResponse(extractText(data));
    if (!parsed) {
      return generateDeterministicBrief(
        payload,
        `${provider} response did not match expected JSON schema; showing offline brief.`,
      );
    }
    return { ...parsed, source, modelLabel };
  } catch {
    return generateDeterministicBrief(
      payload,
      `${provider} request timed out or network unavailable; showing offline brief.`,
    );
  }
}

/**
 * Analyze current telemetry using the selected AI mode, falling back
 * deterministically whenever credentials are absent or a network/API error occurs.
 */
export async function analyzeTelemetry(options: AnalyzeOptions): Promise<SafetyBrief> {
  const {
    payload,
    activeMissionId,
    question,
    config = getAiConfig(),
    fetchImpl = globalThis.fetch,
    timeoutMs = 15000,
  } = options;

  if (config.mode === 'zero-key-demo') {
    const cached = lookupCachedBrief(payload, activeMissionId, question);
    if (cached) return cached;

    if (typeof fetchImpl === 'function') {
      try {
        const response = await fetchWithTimeout(
          fetchImpl,
          '/api/analyze',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              payload,
              question: question?.trim() || undefined,
              preferredProvider: 'auto',
            }),
          },
          timeoutMs,
        );
        if (response.ok) {
          const data = (await response.json()) as {
            provider?: 'groq' | 'gemini';
            model?: string;
            incidentDiagnosis?: string;
            designComparisonNote?: string;
            iaeaEmergencyBrief?: { priorityAction?: string; shelteringAndKI?: string };
          };
          const parsed = parseAnalystResponse(JSON.stringify(data));
          if (parsed) {
            return {
              ...parsed,
              source: data.provider === 'gemini' ? 'gemini-proxy' : 'groq-proxy',
              modelLabel: data.model ?? (data.provider === 'gemini' ? 'gemini-2.5-flash' : 'openai/gpt-oss-20b'),
            };
          }
        }
        if (response.status === 429) {
          return generateDeterministicBrief(
            payload,
            'Demo proxy rate limit reached (HTTP 429); showing offline brief.',
          );
        }
      } catch {
        // Offline or static-only runtime: fall back cleanly to deterministic brief.
      }
    }

    return generateDeterministicBrief(
      payload,
      question?.trim()
        ? 'Live proxy unavailable; showing offline deterministic brief.'
        : undefined,
    );
  }

  if (config.mode === 'gemini-byok') {
    const key = config.geminiKey.trim();
    if (!key) {
      return generateDeterministicBrief(payload, 'No Gemini API key set; showing offline brief.');
    }
    return callProviderJson({
      provider: 'Gemini',
      source: 'gemini-byok',
      modelLabel: config.geminiModel,
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent`,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: buildAnalystSystemPrompt() }] },
          contents: [{ role: 'user', parts: [{ text: buildAnalystUserPrompt(payload, question) }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      },
      extractText: (data) => {
        const typed = data as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        return (
          typed.candidates?.[0]?.content?.parts
            ?.map((part) => part.text ?? '')
            .join('') ?? ''
        );
      },
      payload,
      fetchImpl,
      timeoutMs,
    });
  }

  const groqKey = config.groqKey.trim();
  if (!groqKey) {
    return generateDeterministicBrief(payload, 'No Groq API key set; showing offline brief.');
  }
  return callProviderJson({
    provider: 'Groq',
    source: 'groq-byok',
    modelLabel: config.groqModel,
    url: 'https://api.groq.com/openai/v1/chat/completions',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify({
        model: config.groqModel,
        messages: [
          { role: 'system', content: buildAnalystSystemPrompt() },
          { role: 'user', content: buildAnalystUserPrompt(payload, question) },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
      }),
    },
    extractText: (data) => {
      const typed = data as { choices?: { message?: { content?: string } }[] };
      return typed.choices?.[0]?.message?.content ?? '';
    },
    payload,
    fetchImpl,
    timeoutMs,
  });
}
