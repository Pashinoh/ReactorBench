import { type JSX } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import { blockSpec } from '../../engine/topologyEvaluator';

interface BlockInspectorProps {
  snapshot: AppSnapshot;
}

export default function BlockInspector({ snapshot }: BlockInspectorProps): JSX.Element | null {
  const { selectedBlockId, userControls, topology } = snapshot;
  const block = selectedBlockId ? snapshot.placed.find((b) => b.id === selectedBlockId) : undefined;
  const spec = block ? blockSpec(block.kind) : undefined;

  if (!block) return null;

  return (
    <div className="block-inspector">
      <div className="block-inspector__card">
          <div className="block-inspector__header">
            <span className="inspector__label">{spec?.label ?? ''}</span>
            <button
              type="button"
              className="block-inspector__remove"
              title={`Remove ${spec?.label ?? 'component'} from the canvas`}
              aria-label={`Remove ${spec?.label ?? 'component'} from the canvas`}
              onClick={() => appStore.removeBlock(block.id)}
            >
              REMOVE
            </button>
          </div>

          {block.kind === 'reactor-core' && (
            <>
              <label className="switch-control" htmlFor="control-scram">
                <span className="switch-control__label">SCRAM (Emergency Shutdown)</span>
                <input
                  id="control-scram"
                  name="scram"
                  type="checkbox"
                  className="switch-control__input"
                  checked={userControls.scram}
                  onChange={() => appStore.toggleScram()}
                  aria-label="SCRAM — emergency reactor shutdown"
                />
                <span className="switch-control__track" aria-hidden="true" />
              </label>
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
          )}

          {block.kind === 'power-grid' && (
            <p style={{ fontSize: '11px', color: 'var(--text-steel)', margin: 0 }}>
              Receives steam from the reactor core. Grid connected:{' '}
              {topology.gridConnected ? 'yes' : 'no'}.
            </p>
          )}
          {(block.kind === 'turbine-generator' ||
            block.kind === 'condenser' ||
            block.kind === 'feedwater-pump') && (
            <p style={{ fontSize: '11px', color: 'var(--text-steel)', margin: 0 }}>
              {spec?.summary}
            </p>
          )}
        </div>
    </div>
  );
}
