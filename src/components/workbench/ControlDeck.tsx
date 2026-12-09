import { type JSX } from 'react';
import { type AppSnapshot } from '../../store/useAppStore';
import BlockInspector from '../inspector/BlockInspector';
import FaultCard from './FaultCard';

interface ControlDeckProps {
  snapshot: AppSnapshot;
}

/**
 * One contextual control area for the selected block and the fault switches.
 * Keeping both in a single panel removes the empty inspector card and the
 * duplicated fault list that used to sit below it.
 */
export default function ControlDeck({ snapshot }: ControlDeckProps): JSX.Element {
  const { presetId, selectedBlockId } = snapshot;

  return (
    <section className="control-deck" aria-label="Reactor controls">
      <div className="control-deck__head">
        <h2 className="dock__title" style={{ margin: 0 }}>
          Control
        </h2>
        <span className="control-deck__arch">
          {presetId === 'LEGACY_RBMK' ? 'RBMK' : 'PWR'}
        </span>
      </div>

      {selectedBlockId ? (
        <BlockInspector snapshot={snapshot} />
      ) : (
        <p className="control-deck__hint">Select a block on the canvas to tune it.</p>
      )}

      <h3 className="control-deck__subhead">Fault Injection</h3>
      <FaultCard snapshot={snapshot} />
    </section>
  );
}
