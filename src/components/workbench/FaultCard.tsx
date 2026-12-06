import { type JSX } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';

interface FaultCardProps {
  snapshot: AppSnapshot;
}

export default function FaultCard({ snapshot }: FaultCardProps): JSX.Element {
  const { userControls, presetId } = snapshot;

  return (
    <section className="fault-card" aria-label="Fault injection controls">
      <div className="fault-card__header">
        <h2 className="dock__title" style={{ margin: 0 }}>
          Fault Injection
        </h2>
        <span className="fault-card__arch">{presetId === 'LEGACY_RBMK' ? 'RBMK' : 'PWR'}</span>
      </div>

      <div className="fault-card__list">
        <button
          type="button"
          className={`fault-btn ${userControls.pumpFailed ? 'fault-btn--active' : ''}`}
          aria-pressed={userControls.pumpFailed}
          onClick={() => appStore.togglePumpFailed()}
        >
          <span>Pump Failure</span>
          <span className="fault-btn__state">{userControls.pumpFailed ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          className={`fault-btn ${userControls.heatSinkDisconnected ? 'fault-btn--active' : ''}`}
          aria-pressed={userControls.heatSinkDisconnected}
          onClick={() => appStore.toggleHeatSinkDisconnected()}
        >
          <span>Heat Sink Cut</span>
          <span className="fault-btn__state">
            {userControls.heatSinkDisconnected ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          className={`fault-btn ${userControls.scram ? 'fault-btn--critical' : ''}`}
          aria-pressed={userControls.scram}
          onClick={() => appStore.toggleScram()}
        >
          <span>Emergency SCRAM</span>
          <span className="fault-btn__state">{userControls.scram ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      <button
        type="button"
        className="button button--compact fault-card__reset"
        onClick={() => appStore.resetSimulation()}
      >
        Reset Core &amp; Faults
      </button>
    </section>
  );
}
