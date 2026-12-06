import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import { blockSpec } from '../../engine/topologyEvaluator';
import { findMission } from '../../engine/missions';
import { type SafetyBrief } from '../../engine/safetyAnalyst';
import {
  runInBrowserVerification,
  type VerificationReport,
} from '../../engine/verificationSuite';
import { analyzeTelemetry } from '../../services/aiAdapter';

interface SmartInspectorProps {
  snapshot: AppSnapshot;
}

type TelemetryChannel = 'fuelTempC' | 'thermalPowerW' | 'coolantTempC' | 'reactivity';

const CHANNELS: {
  id: TelemetryChannel;
  label: string;
  shortLabel: string;
  unit: string;
  cssVar: string;
  fallbackColour: string;
}[] = [
  { id: 'fuelTempC', label: 'FUEL TEMP', shortLabel: 'FUEL', unit: '°C', cssVar: '--status-critical', fallbackColour: '#EF4444' },
  { id: 'thermalPowerW', label: 'THERMAL POWER', shortLabel: 'POWER', unit: 'MW', cssVar: '--medium-steam', fallbackColour: '#FBBF24' },
  { id: 'coolantTempC', label: 'COOLANT TEMP', shortLabel: 'COOL', unit: '°C', cssVar: '--medium-coolant', fallbackColour: '#38BDF8' },
  { id: 'reactivity', label: 'REACTIVITY', shortLabel: 'RHO', unit: 'ρ', cssVar: '--accent-tactical', fallbackColour: '#F16D34' },
];

function formatScopeValue(channelId: TelemetryChannel, raw: number): string {
  const value = raw === 0 ? 0 : raw;
  if (channelId === 'thermalPowerW') return `${(value / 1e6).toFixed(0)}MW`;
  if (channelId === 'reactivity') return `${value.toFixed(4)}ρ`;
  return `${value.toFixed(1)}°C`;
}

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
  const scopeTickRef = useRef(0);
  const tabRef = useRef<'telemetry' | 'verify'>('telemetry');

  const [question, setQuestion] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [brief, setBrief] = useState<SafetyBrief | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'telemetry' | 'verify'>('telemetry');
  const [verifyReport, setVerifyReport] = useState<VerificationReport | null>(null);
  const [verifyDurationMs, setVerifyDurationMs] = useState<number | null>(null);

  tabRef.current = inspectorTab;

  const drawScope = useCallback((): void => {
    if (tabRef.current !== 'telemetry' || appStore.getSnapshot().mode !== 'workbench') return;
    const canvas = scopeRef.current;
    if (!canvas) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 10 || height < 10) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const scaledWidth = width * dpr;
    const scaledHeight = height * dpr;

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

    const padX = 10;
    const legendHeight = 36;
    const plotTop = legendHeight + 4;
    const plotBottom = height - 8;
    const plotWidth = width - padX * 2;
    const plotHeight = Math.max(20, plotBottom - plotTop);

    // Subtle horizontal graticule lines behind waveforms.
    ctx.strokeStyle = 'rgba(125, 137, 152, 0.14)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 2; g += 1) {
      const gy = Math.round(plotTop + (plotHeight * g) / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padX, gy);
      ctx.lineTo(width - padX, gy);
      ctx.stroke();
    }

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
      ctx.globalAlpha = 0.92;
      ctx.beginPath();

      for (let i = 0; i < series.length; i += 1) {
        const x = padX + (plotWidth * i) / Math.max(count - 1, 1);
        const normalized = (series[i] - min) / span;
        const y = plotTop + plotHeight * (1 - normalized);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      ctx.stroke();
      ctx.globalAlpha = 1;

      const latest = buffer.latest(channel.id);
      ctx.fillStyle = colour;
      ctx.font = 'bold 10px "Courier New", Courier, monospace';
      const col = channelIndex % 2;
      const row = Math.floor(channelIndex / 2);
      ctx.fillText(
        `${channel.shortLabel} ${formatScopeValue(channel.id, latest)}`,
        padX + col * (plotWidth / 2),
        14 + row * 14
      );
    });
  }, []);

  useEffect(() => {
    const unsubscribe = appStore.subscribeFrame(() => {
      scopeTickRef.current += 1;
      if (scopeTickRef.current % 2 === 0) {
        drawScope();
      }
    });
    return () => unsubscribe();
  }, [drawScope]);

  useEffect(() => {
    if (inspectorTab === 'telemetry') {
      drawScope();
    }
  }, [drawScope, inspectorTab]);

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

  const handleRunVerification = (): void => {
    const start = performance.now();
    const report = runInBrowserVerification();
    const elapsed = Math.round(performance.now() - start);
    setVerifyReport(report);
    setVerifyDurationMs(elapsed);
  };

  return (
    <aside className="inspector" aria-label="Smart Inspector">
      <div className="inspector-tabs" role="tablist" aria-label="Inspector views">
        <button
          type="button"
          role="tab"
          aria-selected={inspectorTab === 'telemetry'}
          className={`inspector-tab ${inspectorTab === 'telemetry' ? 'inspector-tab--active' : ''}`}
          onClick={() => setInspectorTab('telemetry')}
        >
          TELEMETRY &amp; CONTROL
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={inspectorTab === 'verify'}
          className={`inspector-tab ${inspectorTab === 'verify' ? 'inspector-tab--active' : ''}`}
          onClick={() => setInspectorTab('verify')}
        >
          VERIFY &amp; MATH
        </button>
      </div>

      {inspectorTab === 'verify' && (
        <div className="inspector__section">
          <div className="analyst-header">
            <h2 className="inspector__title" style={{ margin: 0 }}>
              In-Browser Verification
            </h2>
            {verifyReport && (
              <span
                className={`verify-badge ${verifyReport.allPassed ? 'verify-badge--pass' : 'verify-badge--fail'}`}
              >
                {verifyReport.allPassed ? 'ALL PASSED' : 'FAILED'}
                {verifyDurationMs !== null ? ` · ${verifyDurationMs} ms` : ''}
              </span>
            )}
          </div>
          <button
            type="button"
            className="button button--primary"
            style={{ width: '100%' }}
            onClick={handleRunVerification}
          >
            Run In-Browser Verification
          </button>

          {verifyReport ? (
            <ul className="verify-list">
              {verifyReport.checks.map((check) => (
                <li
                  key={check.id}
                  className={`verify-item ${check.passed ? 'verify-item--pass' : 'verify-item--fail'}`}
                >
                  <div className="verify-item__head">
                    <span className="verify-item__status">{check.passed ? 'PASS' : 'FAIL'}</span>
                    <span className="verify-item__title">{check.title}</span>
                  </div>
                  <div className="verify-item__detail">{check.detail}</div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="guard-panel__note" style={{ marginTop: 8 }}>
              Runs the real RK4 solver (0.5 ms sub-steps), PWR vs RBMK pump-failure contrast, neural
              OOD guard, and grounding schema check directly in the browser.
            </div>
          )}

          <div className="verify-math-box">
            <div className="analyst-brief__heading">Core Physics Equations</div>
            <p>
              <strong>Point Kinetics:</strong> dP/dt = ((ρ − β) / Λ)·P + λ·C
            </p>
            <p>
              <strong>Reactivity:</strong> ρ = ρ_rod + ρ_scram + α_f·(T_f − T_f0) + α_v·f_void(T_c)
            </p>
            <p>
              <strong>Thermal Balance:</strong> m_f·c_f·dT_f/dt = P − U_A·(T_f − T_c)
            </p>
            <p>
              <strong>Cloud-Shine Dose:</strong> D = C(x,y,0)·E·(μ_en/ρ)/(2μ), Briggs A–F
            </p>
          </div>

          <div className="verify-math-box">
            <div className="analyst-brief__heading">Known Limitations &amp; Failure Cases</div>
            <p>
              <strong>1. Surrogate OOD:</strong> Rapid step-changes outside training bounds trigger{' '}
              <code>LOW CONFIDENCE (OOD)</code>; RK4 solver status always takes precedence.
            </p>
            <p>
              <strong>2. Dose Scope:</strong> External gamma cloud-shine only; inhalation and ground
              deposition are excluded.
            </p>
            <p>
              <strong>3. Teaching Constants:</strong> Steady-state calibrated parameters for
              educational comparison, not licensed engineering predictions.
            </p>
          </div>
        </div>
      )}

      <div style={{ display: inspectorTab === 'telemetry' ? undefined : 'none' }}>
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
          <div className="quick-guide">
            <div>1. Click any block (e.g. Control Rods or Coolant Pump) to adjust controls or inject faults.</div>
            <div>2. Pick a Mission above for a guided walkthrough, or open 02 Impact &amp; Map.</div>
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
              <div className="guard-panel__row" style={{ alignItems: 'center', marginTop: 6 }}>
                <span className="guard-panel__row__label">
                  AI rod target ({Math.round(prediction.recommendedRodInsertion * 100)}%)
                </span>
                <button
                  type="button"
                  className="button button--compact button--primary"
                  disabled={!topology.rodControlConnected}
                  title={
                    topology.rodControlConnected
                      ? 'Apply neural surrogate rod recommendation'
                      : 'Wire Control Rods to Reactor Core to enable'
                  }
                  onClick={() =>
                    appStore.setRodInsertion(
                      Number(prediction.recommendedRodInsertion.toFixed(2))
                    )
                  }
                >
                  Auto-Stabilize
                </button>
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
      </div>
    </aside>
  );
}
