import { memo, type JSX } from 'react';
import { BLOCK_SPECS, type BlockKind, type BlockSpec } from '../../engine/topologyEvaluator';

function DockIcon({ kind }: { kind: BlockKind }): JSX.Element {
  switch (kind) {
    case 'reactor-core':
      return (
        <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="6" y="4" width="12" height="16" rx="5" stroke="#F16D34" strokeWidth="1.6" />
          <path d="M10 9v7M14 9v7" stroke="#F16D34" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'control-rods':
      return (
        <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="8" y="4" width="8" height="16" rx="4" stroke="#38BDF8" strokeWidth="1.6" />
          <path d="M9 12h6" stroke="#22D3EE" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'coolant-pump':
      return (
        <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="7" stroke="#38BDF8" strokeWidth="1.6" />
          <path d="M12 8v8M8 12h8" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'heat-sink':
      return (
        <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M7 7c0-2 10-2 10 0v3l-2 2v7c0 1.5-6 1.5-6 0v-7l-2-2V7z"
            stroke="#22D3EE"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M10 19v-4a2 2 0 0 1 4 0v4" stroke="#F16D34" strokeWidth="1.4" />
        </svg>
      );
    case 'power-grid':
      return (
        <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M8 20L11 5h2l3 15M6 9h12M5 13h14" stroke="#FACC15" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'turbine-generator':
      return (
        <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon points="4,9 12,6 12,18 4,15" stroke="#22D3EE" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="14" y="8" width="6" height="8" rx="1.5" stroke="#FACC15" strokeWidth="1.5" />
        </svg>
      );
    case 'condenser':
      return (
        <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 8h13c1.5 0 1.5 4 0 4H6c-1.5 0-1.5 4 0 4h13" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'feedwater-pump':
      return (
        <svg className="dock__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="6" stroke="#22D3EE" strokeWidth="1.5" />
          <path d="M4 12h2M18 12h2M12 9v6" stroke="#22D3EE" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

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
          title={spec.summary}
        >
          <DockIcon kind={spec.kind} />
          <div className="dock__label">{spec.label}</div>
        </div>
      ))}
    </aside>
  );
}

const ComponentDock = memo(ComponentDockComponent);
export default ComponentDock;
