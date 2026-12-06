import { memo, type JSX } from 'react';
import { BLOCK_SPECS, type BlockSpec } from '../../engine/topologyEvaluator';

function ComponentDockComponent(): JSX.Element {
  const specs: readonly BlockSpec[] = BLOCK_SPECS;

  return (
    <aside className="dock" aria-label="Component dock">
      <h2 className="dock__title">Components</h2>
      {specs.map((spec) => (
        <div
          key={spec.kind}
          className="dock__item"
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData('text/plain', spec.kind);
            event.dataTransfer.effectAllowed = 'move';
          }}
          role="button"
          tabIndex={0}
          aria-label={`Place ${spec.label}`}
        >
          <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" stroke="currentColor" strokeWidth="1.5" rx="2" />
            <path
              d="M7 7h10M7 11h10M7 15h6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <div>
            <div className="dock__label">{spec.label}</div>
            <div className="dock__summary">{spec.summary}</div>
          </div>
        </div>
      ))}
    </aside>
  );
}

const ComponentDock = memo(ComponentDockComponent);
export default ComponentDock;
