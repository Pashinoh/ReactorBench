import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { appStore, useAppSnapshot, type WorkMode } from './store/useAppStore';
import TopBar, { type PanelKey, type PanelVisibility } from './components/layout/TopBar';
import InfiniteCanvas from './components/workbench/InfiniteCanvas';
import ComponentDock from './components/workbench/ComponentDock';
import ControlDeck from './components/workbench/ControlDeck';
import TelemetryBar from './components/workbench/TelemetryBar';
import SmartInspector from './components/inspector/SmartInspector';
import ImpactMapView from './components/impact/ImpactMapView';
import ByokModal from './components/layout/ByokModal';
import McpGuideModal from './components/layout/McpGuideModal';
import GuideModal from './components/layout/GuideModal';
import LiveTourOverlay from './components/layout/LiveTourOverlay';
import { decodeShareHash } from './utils/urlHashCodec';

const LEFT_PANEL_WIDTH = 200;
const RIGHT_PANEL_WIDTH = 320;

/**
 * The render loop (fixed-step physics + oscilloscope) lives outside React and
 * is started/stopped from this single effect. A mount guard ref prevents the
 * React StrictMode double-mount from launching two loops at once.
 */
export default function App(): JSX.Element {
  const loopStarted = useRef(false);
  const snapshot = useAppSnapshot();
  const isImpact = snapshot.mode === 'impact';
  const [mcpGuideOpen, setMcpGuideOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'ai' | 'verify'>('ai');
  const [panels, setPanels] = useState<PanelVisibility>({
    left: true,
    bottom: true,
    right: true,
  });
  const showRight = panels.right && !isImpact;

  const togglePanel = (panel: PanelKey): void => {
    setPanels((prev) => ({ ...prev, [panel]: !prev[panel] }));
  };

  const handleEnsureTourContext = useCallback(
    (mode: WorkMode, requiredPanels: Partial<PanelVisibility>, ensureSafetyTab?: boolean): void => {
      if (appStore.getSnapshot().mode !== mode) {
        appStore.setMode(mode);
      }
      if (
        requiredPanels.left !== undefined ||
        requiredPanels.bottom !== undefined ||
        requiredPanels.right !== undefined
      ) {
        setPanels((prev) => ({
          left: requiredPanels.left ?? prev.left,
          bottom: requiredPanels.bottom ?? prev.bottom,
          right: requiredPanels.right ?? prev.right,
        }));
      }
      if (ensureSafetyTab) {
        setInspectorTab('ai');
      }
    },
    [],
  );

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
      style={!isImpact ? { gridTemplateColumns: showRight ? `1fr ${RIGHT_PANEL_WIDTH}px` : '1fr' } : undefined}
    >
      <header className="top-bar-zone">
        <TopBar
          snapshot={snapshot}
          onOpenMcpGuide={() => setMcpGuideOpen(true)}
          onOpenGuide={() => setGuideOpen(true)}
          panels={panels}
          onTogglePanel={togglePanel}
        />
      </header>
      <main className="canvas-zone">
        {/* Both views stay mounted so the workbench viewport survives a visit
            to the impact map. */}
        <div
          className={`view-layer workbench-layer ${isImpact ? '' : 'view-layer--active'}`}
          style={{ gridTemplateColumns: panels.left ? `${LEFT_PANEL_WIDTH}px 1fr` : '1fr' }}
        >
          {panels.left && (
            <aside className="left-sidebar" aria-label="Components and reactor controls">
              <ComponentDock />
              <ControlDeck snapshot={snapshot} />
            </aside>
          )}
          <div className="workbench-center">
            <div className="workbench-canvas-wrap">
              <InfiniteCanvas snapshot={snapshot} />
            </div>
            {panels.bottom && (
              <div className="workbench-telemetry-wrap">
                <TelemetryBar snapshot={snapshot} />
              </div>
            )}
          </div>
        </div>
        <div className={`view-layer ${isImpact ? 'view-layer--active' : ''}`}>
          <ImpactMapView snapshot={snapshot} showLeft={panels.left} showRight={panels.right} />
        </div>
      </main>
      {!isImpact && panels.right && (
        <aside className="inspector-zone">
          <SmartInspector
            snapshot={snapshot}
            activeTab={inspectorTab}
            onTabChange={setInspectorTab}
          />
        </aside>
      )}
      {snapshot.aiModalOpen && <ByokModal snapshot={snapshot} />}
      {mcpGuideOpen && <McpGuideModal open={mcpGuideOpen} onClose={() => setMcpGuideOpen(false)} />}
      {guideOpen && (
        <GuideModal
          open={guideOpen}
          onClose={() => setGuideOpen(false)}
          onStartTour={() => setTourStep(0)}
        />
      )}
      {tourStep !== null && (
        <LiveTourOverlay
          stepIndex={tourStep}
          onStepChange={setTourStep}
          onClose={() => setTourStep(null)}
          onEnsureContext={handleEnsureTourContext}
        />
      )}
    </div>
  );
}
