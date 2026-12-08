import { useState, type JSX } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import {
  GEMINI_MODELS,
  GROQ_MODELS,
  getDefaultGeminiModel,
  getDefaultGroqModel,
  listGeminiModels as fetchGeminiModels,
  listGroqModels as fetchGroqModels,
  selectBestModelFromList,
  type AiConfig,
  type AiProviderMode,
} from '../../services/aiAdapter';

interface ByokModalProps {
  snapshot: AppSnapshot;
}

/** Keep the selected model id selectable even when it is not in the offered list. */
function withCurrent(models: string[], current: string): string[] {
  return models.includes(current) ? models : [current, ...models];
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
  const [loadingGeminiModels, setLoadingGeminiModels] = useState(false);
  const [loadingGroqModels, setLoadingGroqModels] = useState(false);
  const [geminiLoadError, setGeminiLoadError] = useState(false);
  const [groqLoadError, setGroqLoadError] = useState(false);
  const [liveGeminiModels, setLiveGeminiModels] = useState<string[]>([]);
  const [liveGroqModels, setLiveGroqModels] = useState<string[]>([]);

  const handleLoadGeminiModels = async (): Promise<void> => {
    if (!draft.geminiKey.trim()) return;
    setLoadingGeminiModels(true);
    setGeminiLoadError(false);
    const available = await fetchGeminiModels(draft.geminiKey.trim());
    setLoadingGeminiModels(false);
    if (available.length === 0) {
      setGeminiLoadError(true);
      setLiveGeminiModels([]);
      return;
    }
    setLiveGeminiModels(available);
    const best = selectBestModelFromList(available);
    if (best) {
      setDraft((prev) => ({ ...prev, geminiModel: best }));
    }
  };

  const handleLoadGroqModels = async (): Promise<void> => {
    if (!draft.groqKey.trim()) return;
    setLoadingGroqModels(true);
    setGroqLoadError(false);
    const available = await fetchGroqModels(draft.groqKey.trim());
    setLoadingGroqModels(false);
    if (available.length === 0) {
      setGroqLoadError(true);
      setLiveGroqModels([]);
      return;
    }
    setLiveGroqModels(available);
    const best = selectBestModelFromList(available);
    if (best) {
      setDraft((prev) => ({ ...prev, groqModel: best }));
    }
  };

  const handleSave = (): void => {
    appStore.saveAiConfig(draft);
    appStore.setAiModalOpen(false);
  };

  const handleClear = (): void => {
    appStore.clearAiConfig();
    setDraft({
      mode: 'zero-key-demo',
      geminiKey: '',
      geminiModel: getDefaultGeminiModel(),
      groqKey: '',
      groqModel: getDefaultGroqModel(),
    });
    setGeminiLoadError(false);
    setGroqLoadError(false);
    setLiveGeminiModels([]);
    setLiveGroqModels([]);
  };

  // The stored model id can be an older one that the static list no longer
  // carries, so it is always offered as an option instead of vanishing.
  const displayedGeminiModels = withCurrent(
    liveGeminiModels.length > 0 ? liveGeminiModels : [...GEMINI_MODELS],
    draft.geminiModel,
  );
  const displayedGroqModels = withCurrent(
    liveGroqModels.length > 0 ? liveGroqModels : [...GROQ_MODELS],
    draft.groqModel,
  );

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

              <div className="modal-field-row">
                <div className="modal-field-row__select">
                  <label className="modal-field__label" htmlFor="byok-gemini-model">
                    Gemini Model
                  </label>
                  <select
                    id="byok-gemini-model"
                    className="preset-select"
                    value={draft.geminiModel}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, geminiModel: event.target.value }))
                    }
                    disabled={loadingGeminiModels}
                  >
                    {displayedGeminiModels.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="button"
                  onClick={handleLoadGeminiModels}
                  disabled={loadingGeminiModels || !draft.geminiKey.trim()}
                >
                  {loadingGeminiModels ? 'LOADING...' : 'LOAD AVAILABLE MODELS'}
                </button>
              </div>
              {geminiLoadError && (
                <span className="modal-field__error">
                  Failed to load models. Check API key and network connection.
                </span>
              )}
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

              <div className="modal-field-row">
                <div className="modal-field-row__select">
                  <label className="modal-field__label" htmlFor="byok-groq-model">
                    Groq Model
                  </label>
                  <select
                    id="byok-groq-model"
                    className="preset-select"
                    value={draft.groqModel}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, groqModel: event.target.value }))
                    }
                    disabled={loadingGroqModels}
                  >
                    {displayedGroqModels.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="button"
                  onClick={handleLoadGroqModels}
                  disabled={loadingGroqModels || !draft.groqKey.trim()}
                >
                  {loadingGroqModels ? 'LOADING...' : 'LOAD AVAILABLE MODELS'}
                </button>
              </div>
              {groqLoadError && (
                <span className="modal-field__error">
                  Failed to load models. Check API key and network connection.
                </span>
              )}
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