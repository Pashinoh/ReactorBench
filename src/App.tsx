import { useEffect, useRef, useState, type JSX } from 'react';
import { appStore, useAppSnapshot } from './store/useAppStore';
import TopBar, { type PanelKey, type PanelVisibility } from './components/layout/TopBar';
import InfiniteCanvas from './components/workbench/InfiniteCanvas';
import ComponentDock from './components/workbench/ComponentDock';
import ControlDeck from './components/workbench/ControlDeck';
import TelemetryBar from './components/workbench/TelemetryBar';
import SmartInspector from './components/inspector/SmartInspector';
import ImpactMapView from './components/impact/ImpactMapView';
import ByokModal from './components/layout/ByokModal';
import McpGuideModal from './components/layout/McpGuideModal';
import { decodeShareHash } from './utils/urlHashCodec';

/**
 * The render loop (fixed-step physics + oscilloscope) lives outside React and
 * is started/stopped from this single effect. A mount guard ref prevents the
 * React StrictMode double-mount from launching two loops at once.
 */
export default function App(): JSX.Element {
  const loopStarted = useRef(false);
  const snapshot = useAppSnapshot();
  const isImpact = snapshot.mode === 'impact';
  const [leftWidth, setLeftWidth] = useState(180);
  const [rightWidth, setRightWidth] = useState(320);
  const [bottomHeight, setBottomHeight] = useState(124);
  const [mcpGuideOpen, setMcpGuideOpen] = useState(false);
  const [panels, setPanels] = useState<PanelVisibility>({
    left: true,
    bottom: true,
    right: true,
  });
  const showRight = panels.right && !isImpact;

  const togglePanel = (panel: PanelKey): void => {
    setPanels((prev) => ({ ...prev, [panel]: !prev[panel] }));
  };

  const startDrag = (
    axis: 'left' | 'right' | 'bottom',
    startEvent: React.PointerEvent
  ): void => {
    startEvent.preventDefault();
    const startX = startEvent.clientX;
    const startY = startEvent.clientY;
    const initLeft = leftWidth;
    const initRight = rightWidth;
    const initBottom = bottomHeight;

    const onMove = (event: PointerEvent): void => {
      if (axis === 'left') {
        setLeftWidth(Math.max(164, Math.min(320, initLeft + (event.clientX - startX))));
      } else if (axis === 'right') {
        setRightWidth(Math.max(260, Math.min(480, initRight - (event.clientX - startX))));
      } else {
        setBottomHeight(Math.max(92, Math.min(260, initBottom - (event.clientY - startY))));
      }
    };

    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  useEffect(() => {
    if (loopStarted.current) return;
    if (typeof window !== 'undefined' && window.location.hash) {
      const shared = decodeShareHash(window.location.hash);
      if (shared) appStore.applySharedConfig(shared);
    }
    appStore.start();
    loopStarted.current = true;
    return () => {
      appStore.stop();
      loopStarted.current = false;
    };
  }, []);

  return (
    <div
      className={`app ${isImpact ? 'app--impact' : ''}`}
      style={!isImpact ? { gridTemplateColumns: showRight ? `1fr 4px ${rightWidth}px` : '1fr' } : undefined}
    >
      <header className="top-bar-zone">
        <TopBar
          snapshot={snapshot}
          onOpenMcpGuide={() => setMcpGuideOpen(true)}
          panels={panels}
          onTogglePanel={togglePanel}
        />
      </header>
      <main className="canvas-zone">
        {/* Both views stay mounted so the workbench viewport survives a visit
            to the impact map. */}
        <div
          className={`view-layer workbench-layer ${isImpact ? '' : 'view-layer--active'}`}
          style={{ gridTemplateColumns: panels.left ? `${leftWidth}px 4px 1fr` : '1fr' }}
        >
          {panels.left && (
            <>
              <aside className="left-sidebar" aria-label="Components and reactor controls">
                <ComponentDock />
                <ControlDeck snapshot={snapshot} />
              </aside>
              <div
                className="resizer-x"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize left sidebar"
                onPointerDown={(event) => startDrag('left', event)}
              />
            </>
          )}
          <div className="workbench-center">
            <div className="workbench-canvas-wrap">
              <InfiniteCanvas snapshot={snapshot} />
            </div>
            {panels.bottom && (
              <>
                <div
                  className="resizer-y"
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize telemetry bar"
                  onPointerDown={(event) => startDrag('bottom', event)}
                />
                <div
                  style={{
                    height: `${bottomHeight}px`,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <TelemetryBar snapshot={snapshot} />
                </div>
              </>
            )}
          </div>
        </div>
        <div className={`view-layer ${isImpact ? 'view-layer--active' : ''}`}>
          <ImpactMapView snapshot={snapshot} />
        </div>
      </main>
      {!isImpact && panels.right && (
        <div
          className="resizer-x"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize AI panel"
          onPointerDown={(event) => startDrag('right', event)}
        />
      )}
      {!isImpact && panels.right && (
        <aside className="inspector-zone">
          <SmartInspector snapshot={snapshot} />
        </aside>
      )}
      {snapshot.aiModalOpen && <ByokModal snapshot={snapshot} />}
      {mcpGuideOpen && <McpGuideModal open={mcpGuideOpen} onClose={() => setMcpGuideOpen(false)} />}
    </div>
  );
}
