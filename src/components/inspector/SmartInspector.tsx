import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import { blockSpec } from '../../engine/topologyEvaluator';
import { findMission } from '../../engine/missions';
import { type SafetyBrief } from '../../engine/safetyAnalyst';
import { analyzeTelemetry } from '../../services/aiAdapter';

interface SmartInspectorProps {
  snapshot: AppSnapshot;
}

type TelemetryChannel = 'fuelTempC' | 'thermalPowerW' | 'coolantTempC' | 'reactivity';

const CHANNELS: {
  id: TelemetryChannel;
  label: string;
  unit: string;
  cssVar: string;
  fallbackColour: string;
}[] = [
  { id: 'fuelTempC', label: 'FUEL TEMP', unit: '°C', cssVar: '--status-critical', fallbackColour: '#EF4444' },
  { id: 'thermalPowerW', label: 'THERMAL POWER', unit: 'MW', cssVar: '--medium-steam', fallbackColour: '#FBBF24' },
  { id: 'coolantTempC', label: 'COOLANT TEMP', unit: '°C', cssVar: '--medium-coolant', fallbackColour: '#38BDF8' },
  { id: 'reactivity', label: 'REACTIVITY', unit: 'ρ', cssVar: '--accent-tactical', fallbackColour: '#F16D34' },
];

export default function SmartInspector({ snapshot }: SmartInspectorProps): JSX.Element {
  const {
    selectedBlockId,
    telemetry,
    status,
    prediction,
    userControls,
    topology,
    activeMissionId,
    completedMissionStepIds,
    aiConfig,
  } = snapshot;

  const scopeRef = useRef<HTMLCanvasElement>(null);
  const scopeSizeRef = useRef<{ width: number; height: number } | null>(null);
  const channelColoursRef = useRef<string[] | null>(null);

  const [question, setQuestion] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [brief, setBrief] = useState<SafetyBrief | null>(null);

  const drawScope = useCallback((): void => {
    const canvas = scopeRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scaledWidth = width * dpr;
    const scaledHeight = height * dpr;

    // Only reassign the backing store when the computed pixel size changes;
    // reallocating every frame forces a costly texture re-upload at 60 Hz.
    if (
      scopeSizeRef.current?.width !== scaledWidth ||
      scopeSizeRef.current?.height !== scaledHeight
    ) {
      canvas.width = scaledWidth;
      canvas.height = scaledHeight;
      scopeSizeRef.current = { width: scaledWidth, height: scaledHeight };
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const buffer = appStore.getBuffer();
    const count = buffer.length;
    if (count === 0) return;

    // Canvas 2D ignores CSS var(...) strings, so resolve root tokens once and cache.
    if (!channelColoursRef.current) {
      const styles = getComputedStyle(document.documentElement);
      channelColoursRef.current = CHANNELS.map(
        (channel) => styles.getPropertyValue(channel.cssVar).trim() || channel.fallbackColour
      );
    }
    const resolvedColours = channelColoursRef.current;

    const padding = 24;
    const plotWidth = width - padding * 2;
    const plotHeight = height - padding * 2;

    const minMax = CHANNELS.map((channel) => {
      const series = buffer.series(channel.id);
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < series.length; i += 1) {
        const value = series[i];
        if (value < min) min = value;
        if (value > max) max = value;
      }
      const span = max - min || 1;
      return { min, span };
    });

    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    CHANNELS.forEach((channel, channelIndex) => {
      const { min, span } = minMax[channelIndex];
      const series = buffer.series(channel.id);
      const colour = resolvedColours[channelIndex];

      ctx.strokeStyle = colour;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();

      for (let i = 0; i < series.length; i += 1) {
        const x = padding + (plotWidth * i) / Math.max(count - 1, 1);
        const normalized = (series[i] - min) / span;
        const y = padding + plotHeight * (1 - normalized);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      ctx.stroke();
      ctx.globalAlpha = 1;

      const latest = buffer.latest(channel.id);
      ctx.fillStyle = colour;
      // CSS custom properties are not valid inside a canvas font string, so the
      // monospace stack is written out literally here.
      ctx.font = 'bold 11px "Courier New", Courier, monospace';
      ctx.fillText(
        `${channel.label} ${latest.toFixed(1)}${channel.unit}`,
        padding,
        padding + 14 + channelIndex * 16
      );
    });
  }, []);

  useEffect(() => {
    const unsubscribe = appStore.subscribeFrame(() => {
      drawScope();
    });
    return () => unsubscribe();
  }, [drawScope]);

  const block = selectedBlockId ? snapshot.placed.find((b) => b.id === selectedBlockId) : undefined;
  const spec = block ? blockSpec(block.kind) : undefined;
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
    <aside className="inspector" aria-label="Smart Inspector">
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
        <h2 className="inspector__title">Inspector</h2>

        {!block ? (
          <div style={{ color: 'var(--text-steel)', fontSize: '12px' }}>
            No block selected. Click a block on the canvas.
          </div>
        ) : (
          <>
            <div className="inspector__label" style={{ marginBottom: '10px' }}>
              {spec?.label ?? ''}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-steel)', marginBottom: '14px' }}>
              {spec?.summary ?? ''}
            </div>

            {block.kind === 'reactor-core' && (
              <>
                <div className="toggle-control" role="checkbox" aria-checked={userControls.scram}>
                  <input
                    id="control-scram"
                    name="scram"
                    type="checkbox"
                    checked={userControls.scram}
                    onChange={() => appStore.toggleScram()}
                    aria-label="SCRAM — emergency reactor shutdown"
                  />
                  SCRAM (emergency shutdown)
                </div>
                <div className="range-control">
                  <div className="range-control__row">
                    <span>Rod insertion</span>
                    <span className="range-control__value">
                      {Math.round(userControls.rodInsertion * 100)}%
                    </span>
                  </div>
                  <input
                    id="control-rod-insertion-core"
                    name="rod-insertion-core"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={userControls.rodInsertion}
                    onChange={(event) =>
                      appStore.setRodInsertion(parseFloat(event.target.value))
                    }
                    aria-valuenow={userControls.rodInsertion}
                    aria-valuemin={0}
                    aria-valuemax={1}
                    aria-label="Control rod insertion"
                  />
                </div>
              </>
            )}

            {block.kind === 'control-rods' && (
              <>
                <div className="range-control">
                  <div className="range-control__row">
                    <span>Rod insertion</span>
                    <span className="range-control__value">
                      {Math.round(userControls.rodInsertion * 100)}%
                    </span>
                  </div>
                  <input
                    id="control-rod-insertion-rods"
                    name="rod-insertion-rods"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={userControls.rodInsertion}
                    onChange={(event) =>
                      appStore.setRodInsertion(parseFloat(event.target.value))
                    }
                    aria-valuenow={userControls.rodInsertion}
                    aria-valuemin={0}
                    aria-valuemax={1}
                    aria-label="Control rod insertion"
                  />
                </div>
                <p style={{ fontSize: '11px', color: 'var(--text-steel)', margin: 0 }}>
                  Drives the reactor core&apos;s rod-drive port when wired.
                </p>
              </>
            )}

            {block.kind === 'coolant-pump' && (
              <>
                <div className="range-control">
                  <div className="range-control__row">
                    <span>Pump flow</span>
                    <span className="range-control__value">
                      {Math.round(userControls.pumpFlowMultiplier * 100)}%
                    </span>
                  </div>
                  <input
                    id="control-pump-flow"
                    name="pump-flow"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={userControls.pumpFlowMultiplier}
                    onChange={(event) =>
                      appStore.setPumpFlow(parseFloat(event.target.value))
                    }
                    aria-valuenow={userControls.pumpFlowMultiplier}
                    aria-valuemin={0}
                    aria-valuemax={1}
                    aria-label="Coolant pump flow multiplier"
                  />
                </div>
                <div className="toggle-control" role="checkbox" aria-checked={userControls.pumpFailed}>
                  <input
                    id="control-pump-failed"
                    name="pump-failed"
                    type="checkbox"
                    checked={userControls.pumpFailed}
                    onChange={() => appStore.togglePumpFailed()}
                    aria-label="Inject pump failure"
                  />
                  Pump failure (fault injection)
                </div>
              </>
            )}

            {block.kind === 'heat-sink' && (
              <>
                <div className="toggle-control" role="checkbox" aria-checked={userControls.heatSinkDisconnected}>
                  <input
                    id="control-heat-sink-disconnected"
                    name="heat-sink-disconnected"
                    type="checkbox"
                    checked={userControls.heatSinkDisconnected}
                    onChange={() => appStore.toggleHeatSinkDisconnected()}
                    aria-label="Disconnect heat sink"
                  />
                  Heat sink disconnected (fault injection)
                </div>
              </>
            )}

            {block.kind === 'power-grid' && (
              <p style={{ fontSize: '11px', color: 'var(--text-steel)', margin: 0 }}>
                Receives steam from the reactor core. Grid connected:{' '}
                {topology.gridConnected ? 'yes' : 'no'}.
              </p>
            )}
          </>
        )}
      </div>

      <div className="inspector__section">
        <h2 className="inspector__title">Telemetry</h2>
        <div className="telemetry-grid">
          {CHANNELS.map((channel) => {
            const value = telemetry[channel.id];
            // Normalise -0 to 0 so reactivity never renders as "-0.0000".
            const normalised = value === 0 ? 0 : value;
            const displayValue =
              channel.id === 'thermalPowerW'
                ? (normalised / 1e6).toFixed(1)
                : channel.id === 'reactivity'
                ? normalised.toFixed(4)
                : normalised.toFixed(1);
            const displayUnit = channel.id === 'thermalPowerW' ? 'MW' : channel.unit;
            return (
              <div key={channel.id} className="telemetry-cell">
                <div className="telemetry-cell__name">{channel.label}</div>
                <div className="telemetry-cell__value">{displayValue}</div>
                <div className="telemetry-cell__unit">{displayUnit}</div>
              </div>
            );
          })}
        </div>

        <div className="scope-wrapper" aria-label="Oscilloscope — four telemetry channels">
          <canvas ref={scopeRef} className="scope-canvas" />
        </div>
      </div>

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
                    ? '-1 s'
                    : prediction.timeToThresholdSec.toFixed(1) + ' s'}
                  {prediction.timeToThresholdSec < 0 && (
                    <span style={{ color: 'var(--text-steel)', fontSize: '10px', marginLeft: 6 }}>
                      (below threshold)
                    </span>
                  )}
                </span>
              </div>
              <div className="guard-panel__row">
                <span className="guard-panel__row__label">Confidence</span>
                <span className="guard-panel__row__value">
                  {(prediction.confidence * 100).toFixed(0)}%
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

          <div className="guard-panel__note">
            The deterministic solver decides safety status. The neural surrogate only advises, and
            is flagged out-of-distribution outside its training envelope.
          </div>
        </div>
      </div>

      <div className="inspector__section">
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
