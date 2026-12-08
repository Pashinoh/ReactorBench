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

export const GEMINI_MODELS = ['gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'] as const;
export const GROQ_MODELS = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
] as const;

const DEFAULT_GEMINI_MODEL: GeminiModel = 'gemini-3.6-flash';
const DEFAULT_GROQ_MODEL: GroqModel = 'openai/gpt-oss-20b';

export function getDefaultGeminiModel(): GeminiModel {
  return DEFAULT_GEMINI_MODEL;
}

export function getDefaultGroqModel(): GroqModel {
  return DEFAULT_GROQ_MODEL;
}

export type GeminiModel = (typeof GEMINI_MODELS)[number];
export type GroqModel = (typeof GROQ_MODELS)[number];

export interface AiConfig {
  mode: AiProviderMode;
  geminiKey: string;
  geminiModel: string;
  groqKey: string;
  groqModel: string;
}

export const SESSION_STORAGE_KEY = 'reactorbench.ai.config';

export const DEFAULT_AI_CONFIG: AiConfig = {
  mode: 'zero-key-demo',
  geminiKey: '',
  geminiModel: 'gemini-3.6-flash',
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
    const geminiModel: string = typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim().length > 0
      ? parsed.geminiModel.trim()
      : DEFAULT_AI_CONFIG.geminiModel;
    const groqModel: string = typeof parsed.groqModel === 'string' && parsed.groqModel.trim().length > 0
      ? parsed.groqModel.trim()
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
    geminiModel: config.geminiModel.trim() || DEFAULT_AI_CONFIG.geminiModel,
    groqKey: config.groqKey.trim(),
    groqModel: config.groqModel.trim() || DEFAULT_AI_CONFIG.groqModel,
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

function httpFallbackReason(provider: 'Gemini' | 'Groq', status: number, modelLabel?: string): string {
  if (status === 404 && modelLabel) {
    return `${provider} model "${modelLabel}" not found (HTTP 404). Open API KEY, load the available models, and pick one that the provider lists.`;
  }
  if (status === 400 || status === 401 || status === 403) {
    return `${provider} API key rejected (HTTP ${status}); showing offline brief.`;
  }
  if (status === 429) {
    return `${provider} rate limit reached (HTTP 429); showing offline brief.`;
  }
  return `${provider} request failed (HTTP ${status}); showing offline brief.`;
}

export async function listGeminiModels(
  key: string,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs: number = 5000,
): Promise<string[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`;
    const response = await fetchImpl(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return [];
    const data: unknown = await response.json();
    const typed = data as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const result: string[] = [];
    for (const m of typed.models ?? []) {
      if (m.supportedGenerationMethods?.includes('generateContent')) {
        const id = m.name.replace(/^models\//, '');
        if (id) result.push(id);
      }
    }
    return result;
  } catch {
    return [];
  }
}

export async function listGroqModels(
  key: string,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs: number = 5000,
): Promise<string[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetchImpl('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return [];
    const data: unknown = await response.json();
    const typed = data as { data?: { id: string }[] };
    return typed.data?.map((m) => m.id) ?? [];
  } catch {
    return [];
  }
}

export function selectBestModelFromList(models: string[]): string | null {
  if (models.length === 0) return null;
  const withFlash = models.find((m) => m.includes('flash'));
  if (withFlash) return withFlash;
  const withInstant = models.find((m) => m.includes('instant'));
  if (withInstant) return withInstant;
  if (models.includes('openai/gpt-oss-20b')) return 'openai/gpt-oss-20b';
  return models[0] || null;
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

interface ProviderAttempt {
  modelLabel: string;
  url: string;
  init: RequestInit;
}

/**
 * Try the chosen model first, then the other known ids. Only a 404 (wrong
 * model id) moves on to the next candidate; a rejected key or a rate limit
 * would fail the same way for every id, so those stop immediately.
 */
async function callProviderJson(options: {
  provider: 'Gemini' | 'Groq';
  source: 'gemini-byok' | 'groq-byok';
  attempts: ProviderAttempt[];
  extractText: (data: unknown) => string;
  payload: SafetyGroundingPayload;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<SafetyBrief> {
  const { provider, source, attempts, extractText, payload, fetchImpl, timeoutMs } = options;
  const chosenModel = attempts[0]?.modelLabel;

  for (const attempt of attempts) {
    try {
      const response = await fetchWithTimeout(fetchImpl, attempt.url, attempt.init, timeoutMs);
      if (!response.ok) {
        if (response.status === 404) continue;
        return generateDeterministicBrief(
          payload,
          httpFallbackReason(provider, response.status, attempt.modelLabel),
        );
      }
      const data: unknown = await response.json();
      const parsed = parseAnalystResponse(extractText(data));
      if (!parsed) {
        return generateDeterministicBrief(
          payload,
          `${provider} response did not match expected JSON schema; showing offline brief.`,
        );
      }
      return { ...parsed, source, modelLabel: attempt.modelLabel };
    } catch {
      return generateDeterministicBrief(
        payload,
        `${provider} request timed out or network unavailable; showing offline brief.`,
      );
    }
  }

  return generateDeterministicBrief(payload, httpFallbackReason(provider, 404, chosenModel));
}

/** The user's model first, then the other known ids, without duplicates. */
function candidateModels(selected: string, known: readonly string[]): string[] {
  const ordered = [selected, ...known];
  return ordered.filter((model, index) => model.length > 0 && ordered.indexOf(model) === index);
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
              modelLabel: data.model ?? (data.provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_GROQ_MODEL),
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
    const geminiAttempts = candidateModels(config.geminiModel, GEMINI_MODELS).map((model) => ({
      modelLabel: model,
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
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
      } satisfies RequestInit,
    }));

    return callProviderJson({
      provider: 'Gemini',
      source: 'gemini-byok',
      attempts: geminiAttempts,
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
  const groqAttempts = candidateModels(config.groqModel, GROQ_MODELS).map((model) => ({
    modelLabel: model,
    url: 'https://api.groq.com/openai/v1/chat/completions',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`,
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
    } satisfies RequestInit,
  }));

  return callProviderJson({
    provider: 'Groq',
    source: 'groq-byok',
    attempts: groqAttempts,
    extractText: (data) => {
      const typed = data as { choices?: { message?: { content?: string } }[] };
      return typed.choices?.[0]?.message?.content ?? '';
    },
    payload,
    fetchImpl,
    timeoutMs,
  });
}
