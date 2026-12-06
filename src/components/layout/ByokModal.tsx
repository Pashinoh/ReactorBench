import { useState, type JSX } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import {
  GEMINI_MODELS,
  GROQ_MODELS,
  type AiConfig,
  type AiProviderMode,
  type GeminiModel,
  type GroqModel,
} from '../../services/aiAdapter';

interface ByokModalProps {
  snapshot: AppSnapshot;
}

const MODES: { id: AiProviderMode; label: string; hint: string }[] = [
  {
    id: 'zero-key-demo',
    label: 'Zero-Key Demo',
    hint: 'Mission cache + /api/analyze proxy (Groq & Gemini) + offline physics fallback.',
  },
  {
    id: 'gemini-byok',
    label: 'Google Gemini (BYOK)',
    hint: 'Direct browser fetch to generativelanguage.googleapis.com.',
  },
  {
    id: 'groq-byok',
    label: 'Groq API (BYOK)',
    hint: 'Direct browser fetch to api.groq.com (Llama 3 / GPT OSS).',
  },
];

export default function ByokModal({ snapshot }: ByokModalProps): JSX.Element {
  const [draft, setDraft] = useState<AiConfig>(() => ({ ...snapshot.aiConfig }));

  const handleSave = (): void => {
    appStore.saveAiConfig(draft);
    appStore.setAiModalOpen(false);
  };

  const handleClear = (): void => {
    appStore.clearAiConfig();
    setDraft({
      mode: 'zero-key-demo',
      geminiKey: '',
      geminiModel: 'gemini-2.5-flash',
      groqKey: '',
      groqModel: 'openai/gpt-oss-20b',
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) appStore.setAiModalOpen(false);
      }}
    >
      <div className="modal-card">
        <div className="modal-card__header">
          <h2 id="byok-modal-title" className="modal-card__title">
            Safety Analyst AI Settings
          </h2>
          <button
            type="button"
            className="button"
            onClick={() => appStore.setAiModalOpen(false)}
            aria-label="Close AI settings"
          >
            Close
          </button>
        </div>

        <div className="modal-card__body">
          <div className="modal-modes" role="radiogroup" aria-label="AI execution mode">
            {MODES.map((entry) => (
              <label
                key={entry.id}
                className={`modal-mode ${draft.mode === entry.id ? 'modal-mode--active' : ''}`}
              >
                <input
                  type="radio"
                  name="ai-mode"
                  value={entry.id}
                  checked={draft.mode === entry.id}
                  onChange={() => setDraft((prev) => ({ ...prev, mode: entry.id }))}
                />
                <div>
                  <div className="modal-mode__label">{entry.label}</div>
                  <div className="modal-mode__hint">{entry.hint}</div>
                </div>
              </label>
            ))}
          </div>

          {draft.mode === 'gemini-byok' && (
            <div className="modal-fields">
              <label className="modal-field__label" htmlFor="byok-gemini-key">
                Gemini API Key
              </label>
              <input
                id="byok-gemini-key"
                type="password"
                className="text-input"
                placeholder="AIza..."
                autoComplete="off"
                value={draft.geminiKey}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, geminiKey: event.target.value }))
                }
              />

              <label className="modal-field__label" htmlFor="byok-gemini-model">
                Gemini Model
              </label>
              <select
                id="byok-gemini-model"
                className="preset-select"
                value={draft.geminiModel}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    geminiModel: event.target.value as GeminiModel,
                  }))
                }
              >
                {GEMINI_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </div>
          )}

          {draft.mode === 'groq-byok' && (
            <div className="modal-fields">
              <label className="modal-field__label" htmlFor="byok-groq-key">
                Groq API Key
              </label>
              <input
                id="byok-groq-key"
                type="password"
                className="text-input"
                placeholder="gsk_..."
                autoComplete="off"
                value={draft.groqKey}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, groqKey: event.target.value }))
                }
              />

              <label className="modal-field__label" htmlFor="byok-groq-model">
                Groq Model
              </label>
              <select
                id="byok-groq-model"
                className="preset-select"
                value={draft.groqModel}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    groqModel: event.target.value as GroqModel,
                  }))
                }
              >
                {GROQ_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </div>
          )}

          <p className="modal-card__note">
            Credentials live in browser sessionStorage only and are erased when this tab closes.
            The deterministic RK4 solver remains the sole authority on safety status.
          </p>
        </div>

        <div className="modal-card__footer">
          <button type="button" className="button" onClick={handleClear}>
            CLEAR
          </button>
          <div className="modal-card__actions">
            <button
              type="button"
              className="button"
              onClick={() => appStore.setAiModalOpen(false)}
            >
              Cancel
            </button>
            <button type="button" className="button button--primary" onClick={handleSave}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
