import { useEffect, useRef, type JSX } from 'react';
import { appStore, useAppSnapshot } from './store/useAppStore';
import TopBar from './components/layout/TopBar';
import InfiniteCanvas from './components/workbench/InfiniteCanvas';
import ComponentDock from './components/workbench/ComponentDock';
import SmartInspector from './components/inspector/SmartInspector';
import ImpactMapView from './components/impact/ImpactMapView';
import ByokModal from './components/layout/ByokModal';

/**
 * The render loop (60 FPS physics + oscilloscope) lives outside React and is
 * started/stopped from this single effect. A mount guard ref prevents the
 * React StrictMode double-mount from launching two loops at once.
 */
export default function App(): JSX.Element {
  const loopStarted = useRef(false);
  const snapshot = useAppSnapshot();
  const isImpact = snapshot.mode === 'impact';

  useEffect(() => {
    if (loopStarted.current) return;
    appStore.start();
    loopStarted.current = true;
    return () => {
      appStore.stop();
      loopStarted.current = false;
    };
  }, []);

  return (
    <div className={`app ${isImpact ? 'app--impact' : ''}`}>
      <header className="top-bar-zone">
        <TopBar snapshot={snapshot} />
      </header>
      <main className="canvas-zone">
        {/* Both views stay mounted so the workbench viewport survives a visit
            to the impact map. */}
        <div className={`view-layer ${isImpact ? '' : 'view-layer--active'}`}>
          <ComponentDock />
          <InfiniteCanvas snapshot={snapshot} />
        </div>
        <div className={`view-layer ${isImpact ? 'view-layer--active' : ''}`}>
          <ImpactMapView snapshot={snapshot} />
        </div>
      </main>
      <aside className="inspector-zone">
        <SmartInspector snapshot={snapshot} />
      </aside>
      {snapshot.aiModalOpen && <ByokModal snapshot={snapshot} />}
    </div>
  );
}
