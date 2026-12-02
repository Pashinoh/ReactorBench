import { useEffect, useRef, type JSX } from 'react';
import { appStore, useAppSnapshot } from './store/useAppStore';
import TopBar from './components/layout/TopBar';
import InfiniteCanvas from './components/workbench/InfiniteCanvas';
import ComponentDock from './components/workbench/ComponentDock';
import SmartInspector from './components/inspector/SmartInspector';

/**
 * The render loop (60 FPS physics + oscilloscope) lives outside React and is
 * started/stopped from this single effect. A mount guard ref prevents the
 * React StrictMode double-mount from launching two loops at once.
 */
export default function App(): JSX.Element {
  const loopStarted = useRef(false);
  const snapshot = useAppSnapshot();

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
    <div className="app">
      <header className="top-bar-zone">
        <TopBar snapshot={snapshot} />
      </header>
      <main className="canvas-zone">
        <ComponentDock />
        <InfiniteCanvas snapshot={snapshot} />
      </main>
      <aside className="inspector-zone">
        <SmartInspector snapshot={snapshot} />
      </aside>
    </div>
  );
}
