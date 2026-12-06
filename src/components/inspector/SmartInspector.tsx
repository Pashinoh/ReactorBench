import { type JSX, useState } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import { findMission } from '../../engine/missions';
import { type SafetyBrief } from '../../engine/safetyAnalyst';
import { analyzeTelemetry } from '../../services/aiAdapter';

interface SmartInspectorProps {
  snapshot: AppSnapshot;
}

export default function SmartInspector({ snapshot }: SmartInspectorProps): JSX.Element {
  const {
    status,
    prediction,
    activeMissionId,
    completedMissionStepIds,
    aiConfig,
  } = snapshot;

  const [question, setQuestion] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [brief, setBrief] = useState<SafetyBrief | null>(null);

  const activeMission = activeMissionId ? findMission(activeMissionId) : null;
  const completedSet = new Set(completedMissionStepIds);

  const handleAnalyze = async (): Promise<void> => {
    if (analyzing) return;
    setAnalyzing(true);
    try {
      const payload = appStore.buildCurrentSafetyPayload();
      const result = await analyzeTelemetry({
        payload,
        activeMissionId,
        question,
        config: aiConfig,
      });
      setBrief(result);
    } finally {
      setAnalyzing(false);
    }
  };

  const activeModeBadge =
    aiConfig.mode === 'groq-byok'
      ? `GROQ · ${aiConfig.groqModel}`
      : aiConfig.mode === 'gemini-byok'
        ? `GEMINI · ${aiConfig.geminiModel}`
        : 'ZERO-KEY DEMO';

  return (
    <aside className="inspector" aria-label="AI Safety Panel">
      {activeMission && (
        <div className="inspector__section">
          <div className="mission-header">
            <h2 className="inspector__title" style={{ margin: 0 }}>
              Guided Mission
            </h2>
            <button
              type="button"
              className="button button--compact"
              onClick={() => appStore.startMission(null)}
            >
              Exit
            </button>
          </div>
          <div className="mission-title">{activeMission.title}</div>
          <div className="mission-summary">{activeMission.summary}</div>
          <ul className="mission-steps">
            {activeMission.steps.map((step) => {
              const done = completedSet.has(step.id);
              return (
                <li
                  key={step.id}
                  className={`mission-step ${done ? 'mission-step--done' : ''}`}
                >
                  <span className="mission-step__badge">{done ? 'DONE' : 'TODO'}</span>
                  <span>{step.label}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="inspector__section">
        <h2 className="inspector__title">Predictive Safety Guard</h2>

        <div className="guard-panel">
          <div className="guard-panel__title">Solver verdict vs advisory surrogate</div>

          <div className="guard-panel__status">
            <span
              className="guard-panel__status__dot"
              style={{
                background:
                  status === 'nominal'
                    ? 'var(--status-nominal)'
                    : status === 'caution'
                    ? 'var(--status-caution)'
                    : 'var(--status-critical)',
              }}
              aria-hidden="true"
            ></span>
            <span className="guard-panel__status__label" data-status={status}>
              {status.toUpperCase()}
            </span>
            <span style={{ fontSize: '11px', color: 'var(--text-steel)', marginLeft: 8 }}>
              solver decides safety
            </span>
          </div>

          {prediction ? (
            <>
              <div className="guard-panel__row">
                <span className="guard-panel__row__label">Predicted fuel temp (+10 s)</span>
                <span className="guard-panel__row__value">
                  {prediction.predictedFuelTemp10sC.toFixed(1)} °C
                </span>
              </div>
              <div className="guard-panel__row">
                <span className="guard-panel__row__label">Time to threshold</span>
                <span className="guard-panel__row__value">
                  {prediction.timeToThresholdSec < 0
                    ? '— (below threshold)'
                    : `${prediction.timeToThresholdSec.toFixed(1)} s`}
                </span>
              </div>
              <div className="guard-panel__row">
                <span className="guard-panel__row__label">Confidence</span>
                <span className="guard-panel__row__value">
                  {Math.round(prediction.confidence * 100)}%
                </span>
              </div>
              <div className="guard-panel__row">
                <span className="guard-panel__row__label">Out-of-distribution score</span>
                <span className="guard-panel__row__value">
                  {prediction.oodScore.toFixed(2)}
                  {prediction.outOfDistribution ? ' — ' + prediction.label : ''}
                </span>
              </div>
            </>
          ) : (
            <div className="guard-panel__row">
              <span className="guard-panel__row__label">Surrogate</span>
              <span className="guard-panel__row__value">initialising</span>
            </div>
          )}

          <div
            className="guard-panel__note"
            title="The deterministic solver decides safety status. The neural surrogate only advises, and is flagged out-of-distribution outside its training envelope."
          >
            Advisory surrogate only; solver decides safety.
          </div>
        </div>
      </div>

      <div className="inspector__section inspector__section--grow">
        <div className="analyst-header">
          <h2 className="inspector__title" style={{ margin: 0 }}>
            Safety Analyst
          </h2>
          <span className="analyst-badge">{activeModeBadge}</span>
        </div>

        <form
          className="analyst-form"
          onSubmit={(event) => {
            event.preventDefault();
            void handleAnalyze();
          }}
        >
          <input
            type="text"
            className="text-input"
            placeholder="Optional question about current telemetry..."
            aria-label="Question for Safety Analyst"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <button
            type="submit"
            className="button button--primary"
            disabled={analyzing}
          >
            {analyzing ? 'Analyzing...' : 'Analyze'}
          </button>
        </form>

        {brief ? (
          <div className="analyst-brief">
            <div className="analyst-brief__meta">
              <span>{brief.modelLabel}</span>
              <span>{brief.source.toUpperCase()}</span>
            </div>
            {brief.fallbackReason && (
              <div className="analyst-brief__fallback">{brief.fallbackReason}</div>
            )}
            <div className="analyst-brief__block">
              <div className="analyst-brief__heading">Diagnosis</div>
              <p>{brief.incidentDiagnosis}</p>
            </div>
            <div className="analyst-brief__block">
              <div className="analyst-brief__heading">PWR vs RBMK</div>
              <p>{brief.designComparisonNote}</p>
            </div>
            <div className="analyst-brief__block">
              <div className="analyst-brief__heading">IAEA Emergency Brief</div>
              <p>{brief.iaeaEmergencyBrief.priorityAction}</p>
              <p>{brief.iaeaEmergencyBrief.shelteringAndKI}</p>
            </div>
          </div>
        ) : (
          <div className="guard-panel__note" style={{ marginTop: 8 }}>
            Press Analyze to ground the current solver and plume telemetry into a concise safety
            brief.
          </div>
        )}
      </div>
    </aside>
  );
}
